import { sameNode, walk } from "../syntax";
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
  // Ruby allows `valid?` and `save!`: the mark is part of the name, not of its style.
  const core = name.replace(/^_+|_+$/g, "").replace(/[?!=]$/, "");
  if (core === "" || /^[a-z][a-z0-9]*$/.test(core)) {
    return undefined;
  }
  if (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/.test(core)) {
    return core.length > 1 && !/^[A-Z][a-z]/.test(core) ? "UPPER_CASE" : "PascalCase";
  }
  if (/^[A-Z][a-zA-Z0-9]*$/.test(core)) {
    return "PascalCase";
  }
  if (/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(core)) {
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

// Places where a name is not the local variable even though it is spelled the same:
// `order.userName`, `send(userName=...)`, Ruby's `order.user_name` method call.
const NOT_THE_VARIABLE: [string, string][] = [
  ["attribute", "attribute"],
  ["keyword_argument", "name"],
  ["call", "method"],
];

function isOtherMeaning(node: CodeNode): boolean {
  const parent = node.parent;
  return NOT_THE_VARIABLE.some(([parentType, field]) => parent?.type === parentType && sameNode(parent.childForFieldName(field), node));
}

/**
 * Renames a local variable everywhere in its function. Only for variables declared inside a
 * function: a top-level name may be imported by other files. Gives up when the new name is
 * already used or when a shorthand like `{ userName }` would change meaning.
 */
function localRenameFix(declared: CodeNode, kind: NameKind, newName: string, language: LanguageSpec): Fix | undefined {
  if (language.template || (kind !== "variable" && kind !== "loop")) {
    return undefined;
  }
  let scope = declared.parent;
  while (scope && !language.functionTypes.includes(scope.type)) {
    scope = scope.parent;
  }
  if (!scope) {
    return undefined;
  }
  const occurrences: CodeNode[] = [];
  for (const node of walk(scope)) {
    const sameSpelling = node.text === declared.text;
    if (node.text === newName || (sameSpelling && node.type.startsWith("shorthand_property_identifier"))) {
      return undefined;
    }
    if (sameSpelling && node.type === "identifier" && !isOtherMeaning(node)) {
      occurrences.push(node);
    }
  }
  return {
    title: `Rename "${declared.text}" to "${newName}" in this function`,
    safety: "safe",
    edits: occurrences.map((node) => ({ start: node.startPosition, end: node.endPosition, newText: newName })),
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
    check(root, { language }) {
      const issues: Issue[] = [];
      const reported = new Set<string>();
      for (const { node, kind } of collectDeclaredNames(root, language)) {
        const name = node.text;
        const style = nameStyle(name);
        if (style === undefined || reported.has(name) || (language.imposedNames ?? []).includes(name)) {
          continue;
        }
        const expected = expectedStyles(kind, language, profile);
        if (style !== "mixed" && expected.includes(style)) {
          continue;
        }
        reported.add(name);
        const [main] = expected as [NameStyle];
        const written = style === "mixed" ? "mixes several styles" : `is written in ${style}`;
        issues.push({
          ruleId: NAMING_STYLE_RULE_ID,
          ruleName: "naming-style",
          severity: "info",
          message:
            `"${name}" ${written}, but ${language.displayName} code here uses ${main} for ${KIND_PLURALS[kind]}: ` +
            `write it "${convertName(name, main)}". One style everywhere lets readers guess names.`,
          start: node.startPosition,
          end: node.endPosition,
          fix: style === "mixed" || main === "UPPER_CASE" ? undefined : localRenameFix(node, kind, convertName(name, main), language),
        });
      }
      return issues;
    },
  };
}
