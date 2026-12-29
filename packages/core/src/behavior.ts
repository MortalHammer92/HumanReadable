// What a correction should leave as it was: the texts, the numbers, the calls and the comparisons of the code.
// Rules cannot prove that a program still does the same thing, but they can show where to look.
import { withSyntaxTree } from "./parser";
import { collectDeclaredNames } from "./rules/vagueName";
import { DEFAULT_ALLOWED_NUMBERS } from "./rules/magicNumber";
import { sameNode, walk } from "./syntax";
import { analyzableSource } from "./template";
import type { CodeNode, LanguageSpec } from "./types";

export type FactKind = "definition" | "text" | "number" | "call" | "property" | "operator";

/** How many times each fact is written, by kind. */
export type Facts = Record<FactKind, Map<string, number>>;

const TEXT_TYPE = /^(string|\w*string_literal|template_string|encapsed_string|heredoc|heredoc_body|char_literal|character_literal|interpolated_string_expression|verbatim_string_literal)$/;
const IMPORT_TYPE = /import|include|using_directive|package/;
const CALL_TYPE = /^(call|call_expression|\w*invocation|\w+_call_expression|invocation_expression|new_expression|object_creation_expression)$/;
const CALLEE_FIELDS = ["function", "method", "name", "macro", "constructor", "type"];
const OPERATION_TYPE = /^(binary\w*|boolean_operator|comparison_operator|\w+_expression|not_operator|unary\w*)$/;
const OPERATOR = /^(<=>|[<>]=?|[!=]==?|&&|\|\||and|or|not in|is not|in|is|[-+*/%]|\*\*|\/\/|\?\?)$/;
const PROPERTY_TYPE = /^(attribute|member_expression|member_access_expression|field_access|field_expression|selector_expression|navigation_expression)$/;
const LOADING_CALL = /^(require|require_relative|import)$/;

export function noFacts(): Facts {
  return { definition: new Map(), text: new Map(), number: new Map(), call: new Map(), property: new Map(), operator: new Map() };
}

function note(counts: Map<string, number>, fact: string, count = 1): void {
  counts.set(fact, (counts.get(fact) ?? 0) + count);
}

/** The last word of what is called: `save` in `shop.cart.save(…)`. */
function calledName(call: CodeNode): string | undefined {
  const callee = CALLEE_FIELDS.map((field) => call.childForFieldName(field)).find(Boolean) ?? call.namedChildren[0];
  return /([\p{L}_$][\p{L}\p{N}_$]*[!?]?)\s*(<[^<>()]*>)?$/u.exec(callee?.text ?? "")?.[1];
}

function operatorOf(node: CodeNode): string | undefined {
  const [first, last] = [node.namedChildren[0], node.namedChildren[node.namedChildren.length - 1]];
  if (!OPERATION_TYPE.test(node.type) || !first || !last || node.namedChildren.length < 2) {
    return undefined;
  }
  const between = node.text.slice(first.text.length, node.text.length - last.text.length).trim().replace(/\s+/g, " ");
  const field = node.childForFieldName("operator") ?? node.childForFieldName("operators");
  return [between, field?.text ?? ""].find((text) => OPERATOR.test(text));
}

/** The words that decide what happens next: `true`, `not`, `raise`… A swapped one changes everything. */
function decisiveWord(node: CodeNode): string | undefined {
  if (/^(raise|throw)_(statement|expression)$/.test(node.type) || (node.type === "raise" && node.namedChildren.length > 0)) {
    return "raise";
  }
  if (node.namedChildren.length === 1 && /^(not_operator|unary\w*|prefix\w*)$/.test(node.type) && /^(!|not\b)/.test(node.text)) {
    return "not";
  }
  return node.namedChildren.length === 0 && /^(true|false|none|null|nil|undefined)$/i.test(node.text) ? node.text.toLowerCase() : undefined;
}

/** A text without the code inside it: `Hello {name}` and `Hello {user_name}` say the same thing to the user. */
function writtenText(node: CodeNode): string {
  return node.text.replace(/[$#]?\{[^{}]*\}|\\\([^()]*\)/g, "{…}").replace(/^[a-zA-Z$@]*(["'`]+)([\s\S]*)\1$/, "$2");
}

/** Python writes its documentation as a text alone on its line. */
function isDocumentation(node: CodeNode): boolean {
  return node.parent?.type === "expression_statement" && node.parent.namedChildren.length === 1;
}

/** `cart.save` in `cart.save()` is already noted as a call. */
function isCalled(node: CodeNode): boolean {
  return node.parent !== null && CALL_TYPE.test(node.parent.type) && sameNode(node.parent.namedChildren[0], node);
}

/** Notes the fact that a node stands for, and says whether to look inside it. */
function readNode(node: CodeNode, language: LanguageSpec, facts: Facts): boolean {
  if (language.commentTypes.includes(node.type) || IMPORT_TYPE.test(node.type)) {
    return false;
  }
  if (TEXT_TYPE.test(node.type)) {
    if (!isDocumentation(node)) {
      note(facts.text, writtenText(node));
    }
    return true;
  }
  if (language.numberTypes.includes(node.type)) {
    note(facts.number, node.text);
  }
  const name = CALL_TYPE.test(node.type) ? calledName(node) : undefined;
  if (name && LOADING_CALL.test(name)) {
    return false;
  }
  if (name) {
    note(facts.call, name);
  }
  const property = PROPERTY_TYPE.test(node.type) ? /[\p{L}_$][\p{L}\p{N}_$]*$/u.exec(node.text)?.[0] : undefined;
  if (property && !isCalled(node)) {
    note(facts.property, property);
  }
  const operator = operatorOf(node) ?? decisiveWord(node);
  if (operator) {
    note(facts.operator, operator);
  }
  return true;
}

/** Everything in a file that a readability correction has no reason to change. */
export async function readFacts(source: string, language: LanguageSpec): Promise<Facts> {
  return withSyntaxTree(analyzableSource(source, language), language, (root) => {
    const facts = noFacts();
    const visit = (node: CodeNode): void => {
      if (readNode(node, language, facts)) {
        node.namedChildren.forEach(visit);
      }
    };
    visit(root);
    collectDeclaredNames(root, language)
      .filter(({ kind }) => kind === "function" || kind === "class")
      .forEach(({ node }) => note(facts.definition, node.text));
    return facts;
  });
}

export function addFacts(total: Facts, added: Facts): void {
  for (const kind of Object.keys(total) as FactKind[]) {
    added[kind].forEach((count, fact) => note(total[kind], fact, count));
  }
}

export interface FactChange {
  kind: FactKind;
  fact: string;
  before: number;
  after: number;
}

/**
 * The facts that are gone, new, or for calls and operators written fewer times. Everything is counted over all the
 * changed files, so that moving a function to another file changes nothing. What follows from the correction itself
 * is left out: a new function and the calls to it, a number now written once in a constant, a name in another style.
 */
export function changedFacts(before: Facts, after: Facts): FactChange[] {
  const isRestyled = restyledCalls(before.call, after.call);
  return (Object.keys(before) as FactKind[]).flatMap((kind) => {
    const facts = [...new Set([...before[kind].keys(), ...after[kind].keys()])];
    return facts
      .map((fact) => ({ kind, fact, before: before[kind].get(fact) ?? 0, after: after[kind].get(fact) ?? 0 }))
      .filter((change) => isTelling(change, before, after) && !(kind === "call" && isRestyled(change.fact)));
  });
}

/** Tells the calls that are the same with their name in another style: `thisType` is now `this_type`. */
function restyledCalls(before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>): (name: string) => boolean {
  const letters = (name: string): string => name.replace(/_/g, "").toLowerCase();
  const count = (calls: ReadonlyMap<string, number>, searched: string): number =>
    [...calls].reduce((sum, [name, times]) => (letters(name) === searched ? sum + times : sum), 0);
  return (name) => count(before, letters(name)) === count(after, letters(name));
}

function isTelling({ kind, fact, before: earlier, after: later }: FactChange, before: Facts, after: Facts): boolean {
  if (kind === "operator") {
    return earlier !== later;
  }
  if (kind === "definition") {
    return later === 0;
  }
  // These numbers need no name, so no correction moves them into a constant: each one counts.
  if (kind === "number" && DEFAULT_ALLOWED_NUMBERS.includes(Number(fact))) {
    return earlier !== later;
  }
  if (kind !== "call") {
    return (earlier === 0) !== (later === 0);
  }
  const isNewFunction = !before.definition.has(fact) && after.definition.has(fact);
  const isGoneFunction = before.definition.has(fact) && !after.definition.has(fact);
  return !isNewFunction && !isGoneFunction && (later < earlier || earlier === 0);
}

/** True when a name is still written in this code, comments aside. */
export async function usesName(source: string, language: LanguageSpec, name: string): Promise<number | undefined> {
  return withSyntaxTree(analyzableSource(source, language), language, (root) => {
    for (const node of walk(root)) {
      if (node.namedChildren.length === 0 && node.text === name && !language.commentTypes.includes(node.type)) {
        return node.startPosition.row + 1;
      }
    }
    return undefined;
  });
}
