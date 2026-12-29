import { isInside, walk } from "../syntax";
import type { CodeNode, Issue, LanguageId, Rule } from "../types";

export const UNUSED_NAME_RULE_ID = "HR006";

/** A variable, with the node that creates it. */
interface LocalVariable {
  name: CodeNode;
  createdBy: CodeNode;
}

/** An import, and the names it creates. */
interface ImportedNames {
  node: CodeNode;
  names: CodeNode[];
}

/** How to find imports and local variables in a language. */
interface UnusedNameSpec {
  importTypes: string[];
  importedNames(importNode: CodeNode): (CodeNode | null | undefined)[];
  /** Node type that creates a variable, and the field that holds its name. */
  variableType: string;
  variableField: string;
  /** Scopes where a name is public: a variable directly inside a class is a field that others can read. */
  classTypes: string[];
}

const LOCAL_NAME = "alias";
const PRIVATE_MODULE = /(^|\.)_[a-z]/i;

/** `import a.b` creates `a`; `import a.b as c` creates `c`; `from a import b` creates `b`. */
function pythonImportedNames(importNode: CodeNode): (CodeNode | null | undefined)[] {
  const source = importNode.childForFieldName("module_name");
  // A public module that imports from a private one usually offers these names to everybody.
  if (source && PRIVATE_MODULE.test(source.text)) {
    return [];
  }
  return importNode.namedChildren
    .filter((child) => child.startPosition.column !== source?.startPosition.column || child.startPosition.row !== source.startPosition.row)
    .map((child) => {
      const alias = child.childForFieldName(LOCAL_NAME);
      // `import name as name` is the way to say that a module offers this name to others.
      if (alias) {
        return alias.text === child.childForFieldName("name")?.text ? undefined : alias;
      }
      return child.type === "dotted_name" ? child.namedChildren[0] : undefined;
    });
}

/** `const fs = require("fs")` creates `fs`; `const { join, sep: separator } = require("path")` creates two names. */
function requiredNames(declarator: CodeNode): (CodeNode | null | undefined)[] {
  const name = declarator.childForFieldName("name");
  if (declarator.childForFieldName("value")?.childForFieldName("function")?.text !== "require") {
    return [];
  }
  if (name?.type !== "object_pattern") {
    return [name?.type === "identifier" ? name : undefined];
  }
  return name.namedChildren.map((part) => (part.type === "pair_pattern" ? part.childForFieldName("value") : part));
}

function javascriptImportedNames(importNode: CodeNode): (CodeNode | null | undefined)[] {
  if (importNode.type === "variable_declarator") {
    return requiredNames(importNode);
  }
  const clause = importNode.namedChildren.find((child) => child.type === "import_clause");
  return (clause?.namedChildren ?? []).flatMap((part) => {
    if (part.type === "named_imports") {
      return part.namedChildren.map((specifier) => specifier.childForFieldName(LOCAL_NAME) ?? specifier.childForFieldName("name"));
    }
    return part.type === "namespace_import" ? part.namedChildren[0] : part;
  });
}

/** `import java.util.List` creates `List`; `import java.util.*` creates nothing that can be named. */
function javaImportedNames(importNode: CodeNode): (CodeNode | null | undefined)[] {
  const isWholePackage = importNode.namedChildren.some((child) => child.type === "asterisk");
  const imported = importNode.namedChildren.find((child) => child.type === "scoped_identifier");
  return isWholePackage ? [] : [imported?.childForFieldName("name")];
}

const JAVASCRIPT: UnusedNameSpec = {
  importTypes: ["import_statement", "variable_declarator"],
  importedNames: javascriptImportedNames,
  variableType: "variable_declarator",
  variableField: "name",
  classTypes: ["class_body"],
};

// The other compiled languages already refuse or report unused names by themselves, and Ruby and PHP
// load files without naming what they use.
const SPECS: Partial<Record<LanguageId, UnusedNameSpec>> = {
  python: {
    importTypes: ["import_statement", "import_from_statement"],
    importedNames: pythonImportedNames,
    variableType: "assignment",
    variableField: "left",
    classTypes: ["class_definition"],
  },
  javascript: JAVASCRIPT,
  typescript: JAVASCRIPT,
  tsx: JAVASCRIPT,
  java: {
    importTypes: ["import_declaration"],
    importedNames: javaImportedNames,
    variableType: "variable_declarator",
    variableField: "name",
    classTypes: ["class_body", "interface_body", "enum_body"],
  },
};

// Files whose imports are there for other files: a package's front door, and pytest's shared fixtures.
const OFFERS_ITS_IMPORTS = /(^|[\\/])(__init__|conftest|__main__)\.py$|(^|[\\/])index\.[cm]?[jt]sx?$/;
// JSX needs React in the file without naming it, with the older way to compile it.
const USED_WITHOUT_A_NAME = new Set(["React"]);
// Names that say themselves that nothing uses them.
const SAYS_UNUSED = /^(_.*|\$_.*|dummy|unused.*|ignored?)$/i;
// An import that may fail is often a test, "is this module installed?", and an import under a
// condition stands in for another one in older versions.
const CONDITIONAL_TYPES = ["try_statement", "if_statement"];
// Code that reads variables by name, from a text.
const READS_ANY_NAME = /\b(eval|exec|locals|vars)\s*\(/;
const KEPT_ON_PURPOSE = /noqa|noinspection|eslint-disable|@ts-|pylint|type:\s*ignore|SuppressWarnings/;
const WORD = /[\p{L}\p{N}_$]+/gu;

/** How many times each word appears in a text: comments and strings count, since both can use a name. */
function countWords(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [word] of text.matchAll(WORD)) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

/** The function that holds a variable, or undefined when others can read it: a field, or a name of the whole file. */
function owningFunction(declaration: CodeNode, functionTypes: readonly string[], classTypes: readonly string[]): CodeNode | undefined {
  for (let current = declaration.parent; current; current = current.parent) {
    if (classTypes.includes(current.type)) {
      return undefined;
    }
    if (functionTypes.includes(current.type)) {
      return current;
    }
  }
  return undefined;
}

function unusedIssue(name: CodeNode, message: string): Issue {
  return {
    ruleId: UNUSED_NAME_RULE_ID,
    ruleName: "unused-name",
    severity: "info",
    message: `"${name.text}" ${message}`,
    start: name.startPosition,
    end: name.endPosition,
  };
}

// Anything else in an import is a comment, or a pattern too rare to judge.
const NAME_TYPES = new Set(["identifier", "shorthand_property_identifier_pattern"]);

/** Every import of the file, with the names it creates. */
function importsOf(root: CodeNode, spec: UnusedNameSpec): ImportedNames[] {
  return [...walk(root)]
    .filter((node) => spec.importTypes.includes(node.type))
    .map((node) => ({ node, names: spec.importedNames(node).filter((name) => name && NAME_TYPES.has(name.type)) as CodeNode[] }))
    .filter(({ node, names }) => names.length > 0 || node.type !== spec.variableType);
}

/** Variables created inside a function under a single name: `a, b = pair` often names what it leaves aside. */
function variablesOf(root: CodeNode, spec: UnusedNameSpec): LocalVariable[] {
  return [...walk(root)].flatMap((node) => {
    const name = node.type === spec.variableType ? node.childForFieldName(spec.variableField) : null;
    const isCreated = name?.type === "identifier";
    return isCreated ? [{ name, createdBy: node }] : [];
  });
}

/**
 * HR006 unused-name: flags imports and local variables that nothing uses. They make a reader look for
 * a role that does not exist, and AI tools often leave some behind when they rewrite code. Any other
 * mention of the name, even in a comment or a text, counts as a use: a doubt is never reported.
 */
export function createUnusedNameRule(): Rule {
  return {
    id: UNUSED_NAME_RULE_ID,
    name: "unused-name",
    description: "Imports and local variables should be used.",
    check(root, { language, isTestFile, fileName }) {
      const spec = SPECS[language.id];
      if (!spec || READS_ANY_NAME.test(root.text)) {
        return [];
      }
      const lines = root.text.split("\n");
      const isKept = (name: CodeNode): boolean => KEPT_ON_PURPOSE.test(`${lines[name.startPosition.row - 1] ?? ""}\n${lines[name.startPosition.row] ?? ""}`);
      const canBeUnused = (name: CodeNode): boolean => !USED_WITHOUT_A_NAME.has(name.text) && !SAYS_UNUSED.test(name.text) && !isKept(name);

      // What the other imports mention is where they come from, not a use.
      const imports = importsOf(root, spec);
      const wordsOfImports = countWords(imports.map(({ node }) => node.text).join("\n"));
      const wordsOfFile = countWords(root.text);
      const isMentioned = (name: string): boolean => (wordsOfFile.get(name) ?? 0) > (wordsOfImports.get(name) ?? 0);

      // A file made of imports alone passes them on to other files.
      const definesCode = [...walk(root)].some((node) => language.functionTypes.includes(node.type) || spec.classTypes.includes(node.type));
      const isFrontDoor = !definesCode || OFFERS_ITS_IMPORTS.test(fileName ?? "");
      const unusedImports = (isFrontDoor ? [] : imports)
        .filter(({ node }) => !isInside(node, CONDITIONAL_TYPES))
        .flatMap(({ names }) => names)
        .filter((name) => !isMentioned(name.text) && canBeUnused(name));

      const importedNames = new Set(imports.flatMap(({ names }) => names.map((name) => name.text)));
      // Tests create values just to see that nothing breaks.
      const unusedVariables = isTestFile
        ? []
        : variablesOf(root, spec).filter((found) => {
          const owner = owningFunction(found.createdBy, language.functionTypes, spec.classTypes);
          return owner !== undefined && !importedNames.has(found.name.text) && (countWords(owner.text).get(found.name.text) ?? 0) === 1 && canBeUnused(found.name);
        });
      return [
        ...unusedImports.map((name) => unusedIssue(name, "is imported but never used. Remove it from the imports.")),
        ...unusedVariables.map(({ name }) => unusedIssue(name, "receives a value that nothing reads. Remove the variable, and keep the call if it does something useful.")),
      ];
    },
  };
}
