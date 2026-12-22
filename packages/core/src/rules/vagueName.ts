import { lineCount, walk } from "../syntax";
import type { CodeNode, DeclarationSite, Issue, LanguageSpec, NameKind, Rule } from "../types";
import {
  ALWAYS_ALLOWED,
  FRIENDLY_WORDS,
  GENERIC_FUNCTION_WORDS,
  GENERIC_VERBS,
  GENERIC_WORDS,
  NUMBERED_TECH_BASES,
  SHORT_ALLOWED,
  SHORT_LOOP_ALLOWED,
} from "./vagueNameWords";

export const VAGUE_NAME_RULE_ID = "HR003";
const MAX_SHORT_NAME_LENGTH = 2;
// A numbered name needs a real word before its number: `x1` is a coordinate, `total2` is a duplicate.
const MIN_NUMBERED_BASE_LENGTH = 2;
const DUNDER = "__";

interface DeclaredName {
  node: CodeNode;
  kind: NameKind;
}

// Expressions that usually fit on one line and give short names to their own small pieces,
// like `(a, b) => a - b` or `[p.price for p in products]`.
const ONE_LINE_OWNER_TYPES = [
  "lambda",
  "block",
  "list_comprehension",
  "set_comprehension",
  "dictionary_comprehension",
  "generator_expression",
];

/** Splits `unpaidInvoices`, `unpaid_invoices` or `UNPAID_INVOICES` into ["unpaid", "invoices"]. */
export function splitWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[\s_$]+/)
    .filter((word) => word.length > 0)
    .map((word) => word.toLowerCase());
}

/** Writes words in the language's naming style, to give examples that look like the reader's code. */
function styled(words: string[], language: LanguageSpec): string {
  if (language.namingStyle === "snake_case") {
    return words.join("_");
  }
  return words.map((word, index) => (index === 0 ? word : word[0]?.toUpperCase() + word.slice(1))).join("");
}

/** Adds the names found in a declaration target: a single name, or every name in a pattern like `x, y`. */
function collectNamesIn(target: CodeNode, kind: NameKind, language: LanguageSpec, names: DeclaredName[]): void {
  if (language.identifierTypes.includes(target.type)) {
    names.push({ node: target, kind });
    return;
  }
  if (!language.namePatternTypes.includes(target.type)) {
    return;
  }
  const field = language.namePatternFields[target.type];
  const parts = field ? [target.childForFieldName(field)] : target.namedChildren;
  for (const part of parts) {
    if (part) {
      collectNamesIn(part, kind, language, names);
    }
  }
}

/** Adds the names declared at one declaration site, e.g. the `name` of a function definition. */
function collectNamesAtSite(node: CodeNode, site: DeclarationSite, language: LanguageSpec, names: DeclaredName[]): void {
  const assignedValue = site.valueField ? node.childForFieldName(site.valueField) : null;
  const holdsFunction = assignedValue !== null && language.functionTypes.includes(assignedValue.type);
  const kind: NameKind = holdsFunction ? "function" : site.kind;
  const isTarget = (child: CodeNode): boolean => site.childTypes?.includes(child.type) ?? true;
  const targets = site.field ? [node.childForFieldName(site.field)] : node.namedChildren.filter(isTarget);
  for (const target of targets) {
    if (target) {
      collectNamesIn(target, kind, language, names);
    }
  }
}

/** Finds every name the code declares: functions, classes, variables, parameters and loop variables. */
export function collectDeclaredNames(root: CodeNode, language: LanguageSpec): DeclaredName[] {
  const names: DeclaredName[] = [];
  for (const node of walk(root)) {
    for (const site of language.declarationSites.filter((candidate) => candidate.nodeType === node.type)) {
      collectNamesAtSite(node, site, language, names);
    }
  }
  return names;
}

/** The function, lambda or comprehension a name belongs to, or undefined at the top level. */
function owner(node: CodeNode, language: LanguageSpec): CodeNode | undefined {
  for (let current = node.parent; current; current = current.parent) {
    if (language.functionTypes.includes(current.type) || ONE_LINE_OWNER_TYPES.includes(current.type)) {
      return current;
    }
  }
  return undefined;
}

/** True for names inside a small anonymous one-liner, where short names are normal: `(a, b) => a - b`. */
function belongsToOneLiner(node: CodeNode, language: LanguageSpec): boolean {
  const ownerNode = owner(node, language);
  return ownerNode !== undefined && ownerNode.childForFieldName("name") === null && lineCount(ownerNode) === 1;
}

/** A stable key for a node: web-tree-sitter creates a new object each time a node is read. */
function nodeKey(node: CodeNode | undefined): string {
  return node ? `${node.type}:${node.startPosition.row}:${node.startPosition.column}` : "top-level";
}

/** Everything the checks below need to know about one name. */
interface NameFacts {
  name: string;
  /** The name without the underscores that only mark it as private (`_cache` → `cache`). */
  core: string;
  lower: string;
  words: string[];
  /** The words with trailing numbers removed: `temp3` → `temp`. */
  plainWords: string[];
  kind: NameKind;
  language: LanguageSpec;
  inOneLiner: boolean;
}

type NameCheck = (facts: NameFacts) => string | undefined;

/** 1. A function name made only of a generic verb and generic words: `processData`, `doWork`. */
const genericFunctionName: NameCheck = ({ name, plainWords, kind, language }) => {
  const [verb, ...rest] = plainWords;
  const onlyGenericWords = rest.every((word) => GENERIC_WORDS.has(word) || GENERIC_FUNCTION_WORDS.has(word));
  if (kind !== "function" || verb === undefined || !GENERIC_VERBS.has(verb) || rest.length === 0 || !onlyGenericWords) {
    return undefined;
  }
  return (
    `"${name}" is made only of generic words: it does not say what the function really does. ` +
    `Name the actual task, for example "${styled(["parse", "invoices"], language)}" ` +
    `rather than "${styled(["process", "data"], language)}".`
  );
};

/** 2. The whole name is a catch-all word: `data`, `result`, `tmp`, `newData`. */
const catchAllName: NameCheck = ({ name, lower, words, plainWords, kind, language }) => {
  const friendly = (kind === "loop" || kind === "parameter") && words.length === 1 && FRIENDLY_WORDS.has(lower);
  const allGeneric = plainWords.length > 0 && plainWords.every((word) => GENERIC_WORDS.has(word));
  if (friendly || lower.length <= MAX_SHORT_NAME_LENGTH || !allGeneric) {
    return undefined;
  }
  if (kind === "class") {
    return `"${name}" is a generic name: it does not say what this class represents.`;
  }
  if (kind === "function") {
    return `"${name}" is a generic name: it does not say what this function does.`;
  }
  const what = kind === "loop" ? "loop variable" : kind;
  return (
    `"${name}" is a generic name: it does not say what this ${what} holds. Name it after its content, ` +
    `for example "${styled(["unpaid", "invoices"], language)}" rather than "data".`
  );
};

/** 3. A number that only tells two names apart: `result2`, `user_1`. */
const numberedName: NameCheck = ({ name, core, language }) => {
  const base = /^([A-Za-z_]*[A-Za-z])_?(\d+)$/.exec(core)?.[1];
  if (!base || base.length < MIN_NUMBERED_BASE_LENGTH || NUMBERED_TECH_BASES.has(base.toLowerCase())) {
    return undefined;
  }
  return (
    `"${name}" only differs from "${base}" by a number. Say in the name how it differs, for example ` +
    `"${styled(["total", "before", "tax"], language)}" rather than "${styled(["total"], language)}2".`
  );
};

/** 4. Too short to mean anything, unless it is a well-known short name or part of a one-liner. */
const tooShortName: NameCheck = ({ name, core, lower, kind, language, inOneLiner }) => {
  const wellKnown = SHORT_ALLOWED.has(lower) || (kind === "loop" && SHORT_LOOP_ALLOWED.has(lower));
  if (core.length > MAX_SHORT_NAME_LENGTH || wellKnown || inOneLiner) {
    return undefined;
  }
  return `"${name}" is too short to say what it holds. Use a full word, for example "${styled(["invoice"], language)}" rather than "inv".`;
};

const NAME_CHECKS: NameCheck[] = [genericFunctionName, catchAllName, numberedName, tooShortName];

/** True for Python "dunder" names (`__init__`, `__str__`): the language fixes them. */
function isDunder(name: string): boolean {
  return name.length > DUNDER.length * 2 && name.startsWith(DUNDER) && name.endsWith(DUNDER);
}

/** Returns why a name is vague, as the message to show, or undefined when the name is fine. */
export function explainVagueName(
  name: string,
  kind: NameKind,
  language: LanguageSpec,
  options: { allowedNames: ReadonlySet<string>; inOneLiner: boolean },
): string | undefined {
  const core = name.replace(/^_+|_+$/g, "");
  if (isDunder(name) || core === "" || options.allowedNames.has(name) || ALWAYS_ALLOWED.has(core)) {
    return undefined;
  }
  const words = splitWords(core);
  const facts: NameFacts = {
    name,
    core,
    lower: core.toLowerCase(),
    words,
    plainWords: words.map((word) => word.replace(/\d+$/, "")).filter((word) => word !== ""),
    kind,
    language,
    inOneLiner: options.inOneLiner,
  };
  for (const check of NAME_CHECKS) {
    const message = check(facts);
    if (message) {
      return message;
    }
  }
  return undefined;
}

/**
 * HR003 vague-name: flags names that do not say what they hold or do, like `data`, `result2`,
 * `df` or `processData`. Only names declared in the file are checked: a name that comes from a
 * library (`response.data`) cannot be renamed here, so it is never reported.
 * Each name is reported once per function, even if the code assigns it several times.
 */
export function createVagueNameRule(allowedNames: readonly string[] = []): Rule {
  const allowed = new Set(allowedNames);
  return {
    id: VAGUE_NAME_RULE_ID,
    name: "vague-name",
    description: "Names should say what they hold or what they do.",
    check(root, { language }) {
      const issues: Issue[] = [];
      const reported = new Set<string>();
      for (const { node, kind } of collectDeclaredNames(root, language)) {
        const scopeKey = `${nodeKey(owner(node, language))}/${node.text}`;
        if (reported.has(scopeKey) || language.imposedNames?.includes(node.text)) {
          continue;
        }
        const message = explainVagueName(node.text, kind, language, {
          allowedNames: allowed,
          inOneLiner: belongsToOneLiner(node, language),
        });
        if (message) {
          reported.add(scopeKey);
          issues.push({
            ruleId: VAGUE_NAME_RULE_ID,
            ruleName: "vague-name",
            severity: "info",
            message,
            start: node.startPosition,
            end: node.endPosition,
          });
        }
      }
      return issues;
    },
  };
}
