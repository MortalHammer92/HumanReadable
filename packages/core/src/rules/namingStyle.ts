import { addToList } from "../duplicates";
import { isTextLiteral } from "../fixes/safety";
import { isInside, sameNode, walk } from "../syntax";
import type { CodeNode, Fix, Issue, LanguageSpec, NameKind, NameStyle, Rule } from "../types";
import { collectDeclaredNames, splitWords } from "./vagueName";
import type { StyleProfile } from "../config";

export const NAMING_STYLE_RULE_ID = "HR101";

const KIND_PLURALS: Record<NameKind, string> = {
  function: "functions",
  class: "classes",
  variable: "variables",
  parameter: "parameters",
  loop: "loop variables",
};

/** Finds how a name is written. Returns undefined for one-word lowercase names, which fit both snake_case and camelCase. */
export function nameStyle(name: string): NameStyle | "mixed" | undefined {
  // Ruby allows `valid?` and `save!`, JavaScript `$button` and `clicks$`: the mark is part of the name, not of its style.
  const core = name.replace(/^[_$]+|[_$]+$/g, "").replace(/[?!=]$/, "");
  if (core === "" || /^[a-z][a-z0-9]*$/.test(core)) {
    return undefined;
  }
  if (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/.test(core)) {
    return core.length > 1 && !/^[A-Z][a-z]/.test(core) ? "UPPER_CASE" : "PascalCase";
  }
  if (/^[A-Z][a-zA-Z0-9]*$/.test(core)) {
    return "PascalCase";
  }
  if (/^[a-z][a-z0-9]*(_+[a-z0-9]+)+$/.test(core)) {
    return "snake_case";
  }
  if (/^[a-z][a-zA-Z0-9]*$/.test(core)) {
    return "camelCase";
  }
  return "mixed";
}

/** Rewrites a name in another style: `userName` → `user_name`. */
export function convertName(name: string, style: NameStyle): string {
  const words = splitWords(name);
  const capitalized = words.map((word) => (word[0]?.toUpperCase() ?? "") + word.slice(1));
  switch (style) {
    case "snake_case":
      return words.join("_");
    case "UPPER_CASE":
      return words.join("_").toUpperCase();
    case "PascalCase":
      return capitalized.join("");
    case "camelCase":
      return (words[0] ?? "") + capitalized.slice(1).join("");
  }
}

/** Styles a reader expects for this kind of name in this language and project. */
function expectedStyles(kind: NameKind, language: LanguageSpec, profile: StyleProfile | undefined): NameStyle[] {
  if (kind === "class") {
    return ["PascalCase"];
  }
  const usual = profile?.naming?.[language.id] ?? language.namingStyle;
  // Constants are written in UPPER_CASE in every language covered.
  const constants: NameStyle[] = kind === "variable" ? ["UPPER_CASE"] : [];
  return [usual, ...constants, ...(language.extraNamingStyles?.[kind] ?? [])];
}

// Functions that reach local variables by their name in a text: `locals()`, `eval("total")`, `compact('total')`.
const DYNAMIC_ACCESS = new Set(["locals", "vars", "eval", "exec", "binding", "compact", "extract", "get_defined_vars", "local_variable_get", "local_variable_set"]);
// Nodes where only the first part is a variable: `order.userName`, `Order::user_name`.
const MEMBER_TYPE = /^(attribute|call|.*(member|field|selector|navigation|scoped|scope_resolution|qualified).*)$/;
// Nodes that start with the name of something else than a variable: an argument, a field, a label.
const LABEL_TYPE = /^(keyword_argument|keyword_pattern|named_argument|name_colon|keyed_element|labeled_statement|pair)$/;

function isOtherMeaning(node: CodeNode): boolean {
  const parent = node.parent;
  if (!parent) {
    return false;
  }
  const isFirst = sameNode(parent.namedChildren[0] ?? null, node);
  if (LABEL_TYPE.test(parent.type)) {
    return isFirst;
  }
  // `run(job)` starts with its function, which can be a variable; Ruby's `order.total` has a method there.
  const isMethodName = parent.type === "call" && sameNode(parent.childForFieldName("method"), node);
  return isMethodName || (MEMBER_TYPE.test(parent.type) && parent.type !== "call" && !isFirst);
}

/** Why the name cannot be replaced safely everywhere in the function: it may be reached in another way. */
function isReachedOtherwise(node: CodeNode, name: string, language: LanguageSpec): boolean {
  if (node.type.startsWith("shorthand_property_identifier") && node.text === name) {
    return true;
  }
  if (/^(global|nonlocal)_statement$/.test(node.type)) {
    return node.namedChildren.some((declared) => declared.text === name);
  }
  if (isTextLiteral(node) && new RegExp(`(^|[^\\w{])${name}([^\\w]|$)`).test(node.text)) {
    return true;
  }
  // `{ total: total }` in C# and Go: the first is a field, and grammars do not always tell them apart.
  const isInitializer = node.type === "initializer_expression" || node.type === "literal_value";
  if (isInitializer && node.namedChildren.some((part) => part.namedChildren[0]?.text === name)) {
    return true;
  }
  return node.type === "identifier" && (DYNAMIC_ACCESS.has(node.text) || (node.text === name && isParameter(node, language)));
}

/** True for a parameter: callers may use its name, as in `resize(maxWidth=10)`. */
function isParameter(node: CodeNode, language: LanguageSpec): boolean {
  for (let current = node.parent; current && !language.functionTypes.includes(current.type); current = current.parent) {
    if (/parameters?$/.test(current.type)) {
      return true;
    }
  }
  return false;
}

interface DeclaredName {
  node: CodeNode;
  kind: NameKind;
}

/**
 * Every place to change to rename a local variable in its function. Only for variables declared
 * inside a function: a top-level name may be imported by other files. Empty when the new name is
 * already used, or when the variable may be reached in a way the syntax tree does not show.
 */
function localOccurrences({ node: declared, kind }: DeclaredName, newName: string, language: LanguageSpec): CodeNode[] {
  let scope = declared.parent;
  while (scope && !language.functionTypes.includes(scope.type)) {
    scope = scope.parent;
  }
  if (!scope || (kind !== "variable" && kind !== "loop")) {
    return [];
  }
  const occurrences: CodeNode[] = [];
  for (const node of walk(scope)) {
    if (node.text === newName || isReachedOtherwise(node, declared.text, language)) {
      return [];
    }
    if (node.text === declared.text && node.type === "identifier" && !isOtherMeaning(node)) {
      occurrences.push(node);
    }
  }
  return occurrences;
}

/** Renames a local variable in every function of the file that has one with this name. */
function localRenameFix(sameNames: readonly DeclaredName[], newName: string, language: LanguageSpec): Fix | undefined {
  if (language.template || language.fixesLeftOut?.includes("names")) {
    return undefined;
  }
  const occurrences = new Map<string, CodeNode>();
  for (const declared of sameNames) {
    const { row, column } = declared.node.startPosition;
    // A variable assigned several times is declared several times: its function is already done.
    const isDone = occurrences.has(`${row}:${column}`);
    for (const node of isDone ? [] : localOccurrences(declared, newName, language)) {
      occurrences.set(`${node.startPosition.row}:${node.startPosition.column}`, node);
    }
  }
  if (occurrences.size === 0) {
    return undefined;
  }
  return {
    title: `Rename the local variable "${sameNames[0]?.node.text}" to "${newName}"`,
    safety: "safe",
    edits: [...occurrences.values()].map((node) => ({ start: node.startPosition, end: node.endPosition, newText: newName })),
  };
}

/** Every declared name of the file, with all the places that declare it. */
function namesByText(root: CodeNode, language: LanguageSpec): Map<string, DeclaredName[]> {
  const declaredByName = new Map<string, DeclaredName[]>();
  for (const declared of collectDeclaredNames(root, language)) {
    addToList(declaredByName, declared.node.text, declared);
  }
  return declaredByName;
}

// `visit_ClassDef`, `do_GET`, `test_HTTPClient`, Go's `ExampleCart_Total`: the end of the name is the name of something else.
const NAMED_AFTER = /^(visit|depart|do|test|handle)_[A-Z]|^(Test|Benchmark|Example|Fuzz)[A-Z]\w*_/;
const LONGEST_ACRONYM = 5;

/** True for a method of a class with a parent: the parent may have chosen the name (`assertEqual`, `paintEvent`). */
function mayBeInherited(node: CodeNode): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === "class_definition") {
      const parents = current.childForFieldName("superclasses")?.namedChildren ?? [];
      return parents.some((parent) => parent.text !== "object");
    }
  }
  return false;
}

/** Names whose style has a reason that the file does not choose. */
function hasReasonForStyle({ node, kind }: DeclaredName, language: LanguageSpec): boolean {
  const name = node.text.replace(/^_+/, "");
  const isAcronym = kind === "class" && name.length <= LONGEST_ACRONYM && name === name.toUpperCase();
  const isAlias = kind === "variable" && nameStyle(name) === language.aliasStyle && !isInside(node, language.functionTypes);
  const isInherited = kind === "function" && nameStyle(name) === "camelCase" && mayBeInherited(node);
  return isAcronym || isAlias || isInherited || NAMED_AFTER.test(name);
}

/** The issue of a name declared once or more, or undefined when its style is fine. */
function namingIssue(sameNames: readonly DeclaredName[], language: LanguageSpec, profile?: StyleProfile): Issue | undefined {
  const styleOf = (node: CodeNode): ReturnType<typeof nameStyle> => nameStyle(language.namePrefix ? node.text.replace(language.namePrefix, "") : node.text);
  const misnamed = sameNames.find(({ node, kind }) => {
    const style = styleOf(node);
    return style === "mixed" || (style !== undefined && !expectedStyles(kind, language, profile).includes(style));
  });
  if (!misnamed || (language.imposedNames ?? []).includes(misnamed.node.text) || hasReasonForStyle(misnamed, language)) {
    return undefined;
  }
  const { node, kind } = misnamed;
  const style = styleOf(node);
  const [main] = expectedStyles(kind, language, profile) as [NameStyle];
  const betterName = convertName(node.text, main);
  const written = style === "mixed" ? "mixes several styles" : `is written in ${style}`;
  return {
    ruleId: NAMING_STYLE_RULE_ID,
    ruleName: "naming-style",
    severity: "info",
    message:
      `"${node.text}" ${written}, but ${language.displayName} code here uses ${main} for ${KIND_PLURALS[kind]}: ` +
      `write it "${betterName}". One style everywhere lets readers guess names.`,
    start: node.startPosition,
    end: node.endPosition,
    fix: style === "mixed" || main === "UPPER_CASE" ? undefined : localRenameFix(sameNames, betterName, language),
  };
}

/**
 * HR101 naming-style: flags names written in a style the language or the project does not use,
 * like `userName` in Python or a name mixing styles like `get_userName`. AI tools often switch
 * styles between two answers; a single style lets readers guess names without looking them up.
 */
export function createNamingStyleRule(profile?: StyleProfile): Rule {
  return {
    id: NAMING_STYLE_RULE_ID,
    name: "naming-style",
    description: "Names should follow one naming style per kind of name.",
    check: (root, { language }) =>
      [...namesByText(root, language).values()].flatMap((sameNames) => namingIssue(sameNames, language, profile) ?? []),
  };
}
