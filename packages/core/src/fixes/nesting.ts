import { walk } from "../syntax";
import type { CodeNode, Fix, LanguageSpec, Point } from "../types";
import { collectDeclaredNames } from "../rules/vagueName";
import { dedentLines } from "./edits";
import { holdsMultilineText } from "./safety";

// Expressions that can be combined with `and`/`&&` as they are. Anything else gets parentheses: a
// needless pair is harmless, a missing one changes what the program does.
const ATOMIC_EXPRESSIONS = new Set([
  "identifier", "variable_name", "instance_variable", "constant", "true", "false", "nil", "null", "none", "integer", "boolean_literal",
  "call", "call_expression", "function_call_expression", "member_call_expression", "invocation_expression", "method_invocation",
  "attribute", "member_expression", "member_access_expression", "field_access", "field_expression", "selector_expression",
  "subscript", "subscript_expression", "element_access_expression", "element_reference", "parenthesized_expression", "parenthesized_statements",
]);
// Operators that bind tighter than `and`/`&&` in every language covered.
const TIGHT_OPERATORS = new Set(["==", "!=", "===", "!==", "<", ">", "<=", ">=", "+", "-", "*", "/", "%", "&&"]);
const CONDITION_WRAPPERS = new Set(["parenthesized_expression", "condition", "condition_clause"]);
const COMPARISONS = new Set(["comparison_operator", "binary_expression", "binary"]);

const LOOP_TYPES = new Set(["for_statement", "for_in_statement", "while_statement", "enhanced_for_statement", "for_each_statement", "foreach_statement", "for_range_loop", "for_expression", "while_expression", "loop_expression"]);
// Ruby loops and blocks (`each do … end`): `next` skips to the next item in all of them.
const RUBY_LOOP_TYPES = new Set(["do_block", "block", "while", "until", "for"]);
const RUBY_LOOP_BODIES = new Set(["body_statement", "block_body", "do"]);
// Blocks of statements in braces: JavaScript, Java, C# and Go call them differently, PHP too.
const BRACE_BLOCKS = new Set(["block", "statement_block", "compound_statement"]);

type Family = "python" | "javascript" | "ruby" | "go" | "rust";

function familyOf(language: LanguageSpec): Family | undefined {
  if (language.template || language.fixesLeftOut?.includes("nesting")) {
    // In templates, code is split across tags: moving it around could break the markup.
    return undefined;
  }
  if (language.id === "python" || language.id === "ruby" || language.id === "go" || language.id === "rust") {
    return language.id;
  }
  // Java, C#, PHP and Go share JavaScript's `if (a && b) { … }` and `continue;`.
  return "javascript";
}

/** The condition of an `if`, without the parentheses JavaScript puts around it. */
function conditionOf(ifNode: CodeNode): CodeNode | null {
  const condition = ifNode.childForFieldName("condition");
  // Java and C++ wrap the condition in a node of their own that holds the parentheses.
  if (condition && CONDITION_WRAPPERS.has(condition.type) && condition.namedChildren.length === 1) {
    return condition.namedChildren[0] ?? null;
  }
  return condition;
}

/** True when a condition may hold a C macro: what it stands for can be `a || b`, without parentheses. */
function mayHoldMacro(condition: CodeNode): boolean {
  let root = condition;
  while (root.parent) {
    root = root.parent;
  }
  if (root.type !== "translation_unit") {
    return false;
  }
  const isMacro = (name: string): boolean => /^[A-Z_][A-Z0-9_]*$/.test(name) || new RegExp(`#[ \\t]*define[ \\t]+${name}\\b`).test(root.text);
  return [...namesIn(condition)].some(isMacro);
}

function needsParentheses(condition: CodeNode, family: Family): boolean {
  if (mayHoldMacro(condition)) {
    return true;
  }
  if (ATOMIC_EXPRESSIONS.has(condition.type)) {
    return false;
  }
  if (family === "python" && (condition.type === "comparison_operator" || condition.type === "not_operator")) {
    return false;
  }
  const operator = condition.childForFieldName("operator")?.text ?? "";
  return !(COMPARISONS.has(condition.type) && TIGHT_OPERATORS.has(operator));
}

function grouped(condition: CodeNode, family: Family): string {
  return needsParentheses(condition, family) ? `(${condition.text})` : condition.text;
}

function negated(condition: CodeNode, family: Family): string {
  if (family === "python") {
    return `not ${grouped(condition, family)}`;
  }
  return ATOMIC_EXPRESSIONS.has(condition.type) && !mayHoldMacro(condition) ? `!${condition.text}` : `!(${condition.text})`;
}

/**
 * Go's `if value, ok := find(); ok`, C++'s `if (int* place = find())` and Rust's `if let Some(place) = find()` declare names for their body: the
 * condition cannot be moved alone. C++'s `if constexpr` is another kind of `if`, not to be mixed either.
 */
function isSpecialIf(ifNode: CodeNode): boolean {
  const condition = ifNode.childForFieldName("condition");
  const declares = [condition, ...(condition?.namedChildren ?? [])].some((part) => /declaration|init_statement|let_condition|let_chain/.test(part?.type ?? ""));
  return ifNode.childForFieldName("initializer") !== null || declares || /^if\s+(constexpr|consteval)\b/.test(ifNode.text);
}

function namesIn(node: CodeNode): Set<string> {
  return new Set([...walk(node)].filter((inside) => inside.type === "identifier").map((inside) => inside.text));
}

/**
 * True when the body declares a name that its condition uses: next to each other in the same
 * block, the condition would see the wrong one (`if (user) { const user = … }`).
 */
function hidesNamesOf(condition: CodeNode, statements: readonly CodeNode[], language: LanguageSpec): boolean {
  const used = namesIn(condition);
  const declarations = statements.filter((statement) => /declaration/.test(statement.type));
  return declarations.some((declaration) => collectDeclaredNames(declaration, language).some(({ node }) => used.has(node.text)));
}

function isIf(node: CodeNode | null | undefined): node is CodeNode {
  return node !== null && node !== undefined && ["if_statement", "if", "if_expression"].includes(node.type);
}

/** True for an `if` with no `else` or `elif` branch. */
function hasNoAlternative(ifNode: CodeNode): boolean {
  const branches = ifNode.namedChildren.some((child) => child.type === "elif_clause" || child.type === "else_clause");
  return ifNode.childForFieldName("alternative") === null && !branches;
}

function bodyOf(node: CodeNode): CodeNode | null {
  return node.childForFieldName("consequence") ?? node.childForFieldName("body");
}

/** The single statement of a block, or null if the block holds several statements or a comment. */
function onlyStatement(block: CodeNode | null): CodeNode | null {
  if (!block) {
    return null;
  }
  if (block.type === "if_statement") {
    // JavaScript allows `if (a) if (b) ...` without braces: the body is the statement itself.
    return block;
  }
  const [only, ...others] = block.namedChildren;
  // Rust wraps an `if` used as a statement in a node of its own.
  const statement = only?.type === "expression_statement" ? (only.namedChildren.find(isIf) ?? only) : only;
  return others.length === 0 ? (statement ?? null) : null;
}

function isBefore(first: Point, second: Point): boolean {
  return first.row < second.row || (first.row === second.row && first.column < second.column);
}

/**
 * True when every comment inside `replaced` sits in the part of the code the fix keeps
 * (`kept`, from its start to its end). A fix must never make a comment disappear.
 */
function keepsEveryComment(replaced: CodeNode, keptStart: Point, keptEnd: Point, language: LanguageSpec): boolean {
  for (const node of walk(replaced)) {
    const isComment = language.commentTypes.includes(node.type);
    if (isComment && (isBefore(node.startPosition, keptStart) || isBefore(keptEnd, node.endPosition))) {
      return false;
    }
  }
  return true;
}

/**
 * The indentation characters of `node`'s line (spaces or tabs, as written in the file), read from
 * the line of `inner`, which is indented at least as much.
 */
function indentationOf(node: CodeNode, inner: CodeNode, owner: CodeNode): string {
  const line = fullLines(owner, inner.startPosition.row, inner.startPosition.row);
  return (/^[ \t]*/.exec(line)?.[0] ?? "").slice(0, node.startPosition.column);
}

/** The full lines of `owner` from row `firstRow` to row `lastRow`, with their indentation. */
function fullLines(owner: CodeNode, firstRow: number, lastRow: number): string {
  const lines = owner.text.split(/\r?\n/);
  return lines.slice(firstRow - owner.startPosition.row, lastRow - owner.startPosition.row + 1).join("\n");
}

/**
 * `if a:` holding only `if b:` becomes `if a and b:`, one level less deep. Returns undefined when
 * the two `if` cannot be merged without changing what the code does.
 */
export function mergeNestedIf(outer: CodeNode, language: LanguageSpec): Fix | undefined {
  const family = familyOf(language);
  const inner = onlyStatement(bodyOf(outer));
  const innerBody = inner ? bodyOf(inner) : null;
  const outerCondition = conditionOf(outer);
  const innerCondition = inner ? conditionOf(inner) : null;
  if (!family || !isIf(outer) || !isIf(inner) || !innerBody || !outerCondition || !innerCondition) {
    return undefined;
  }
  if (outer.type !== inner.type || !hasNoAlternative(outer) || !hasNoAlternative(inner)) {
    return undefined;
  }
  if (isSpecialIf(outer) || isSpecialIf(inner) || holdsMultilineText(outer)) {
    return undefined;
  }
  // Ruby's `then` block starts right after the condition, so look at its first statement instead.
  const firstStatement = innerBody.namedChildren[0] ?? innerBody;
  const bodyOnSameLine = firstStatement.startPosition.row === inner.startPosition.row;
  if (bodyOnSameLine && family === "ruby") {
    return undefined;
  }
  if (!keepsEveryComment(outer, firstStatement.startPosition, innerBody.endPosition, language)) {
    return undefined;
  }
  const shift = inner.startPosition.column - outer.startPosition.column;
  const both = `${grouped(outerCondition, family)} ${family === "python" ? "and" : "&&"} ${grouped(innerCondition, family)}`;
  const bodyLines = dedentLines(fullLines(inner, firstStatement.startPosition.row, innerBody.endPosition.row), shift);
  const newTextByFamily: Record<Family, () => string> = {
    python: () => (bodyOnSameLine ? `if ${both}: ${innerBody.text}` : `if ${both}:\n${bodyLines}`),
    javascript: () => `if (${both}) ${dedentLines(innerBody.text, shift, true)}`,
    go: () => `if ${both} ${dedentLines(innerBody.text, shift, true)}`,
    rust: () => `if ${both} ${dedentLines(innerBody.text, shift, true)}`,
    ruby: () => `if ${both}\n${bodyLines}\n${indentationOf(outer, firstStatement, inner)}end`,
  };
  return {
    title: "Merge the two nested conditions into one",
    safety: "safe",
    edits: [{ start: outer.startPosition, end: outer.endPosition, newText: newTextByFamily[family]() }],
  };
}

/** The loop whose body holds `ifNode` directly, or null. */
function enclosingLoop(ifNode: CodeNode, family: Family | undefined): CodeNode | null {
  const [bodyTypes, loopTypes] = family === "ruby" ? [RUBY_LOOP_BODIES, RUBY_LOOP_TYPES] : [BRACE_BLOCKS, LOOP_TYPES];
  const place = ifNode.parent?.type === "expression_statement" ? ifNode.parent.parent : ifNode.parent;
  const loop = place && bodyTypes.has(place.type) ? place.parent : null;
  return loop && loopTypes.has(loop.type) ? loop : null;
}

/**
 * A loop whose whole body is `if condition: ...` becomes "skip the item when the condition is
 * false" (`if not condition: continue`), so the rest of the body moves up one level.
 */
export function guardClauseInLoop(ifNode: CodeNode, language: LanguageSpec): Fix | undefined {
  const family = familyOf(language);
  const loop = enclosingLoop(ifNode, family);
  const body = isIf(ifNode) ? bodyOf(ifNode) : null;
  const condition = isIf(ifNode) ? conditionOf(ifNode) : null;
  if (!family || !loop || !body || !condition) {
    return undefined;
  }
  const loopHasElse = loop.namedChildren.some((child) => child.type === "else_clause");
  const statements = family === "python" || body.type === "then" || BRACE_BLOCKS.has(body.type) ? body.namedChildren : [];
  const [first] = statements;
  const last = statements[statements.length - 1];
  if (loopHasElse || !hasNoAlternative(ifNode) || bodyOf(loop)?.namedChildren.length !== 1 || !first || !last) {
    return undefined;
  }
  if (isSpecialIf(ifNode) || holdsMultilineText(ifNode) || hidesNamesOf(condition, statements, language)) {
    return undefined;
  }
  if (first.startPosition.row === ifNode.startPosition.row || !keepsEveryComment(ifNode, first.startPosition, last.endPosition, language)) {
    return undefined;
  }
  // Reuse the file's own indentation characters, spaces or tabs.
  const firstLineIndent = /^[ \t]*/.exec(fullLines(ifNode, first.startPosition.row, first.startPosition.row))?.[0] ?? "";
  const indent = firstLineIndent.slice(0, ifNode.startPosition.column);
  const step = firstLineIndent.slice(ifNode.startPosition.column);
  const movedUp = dedentLines(fullLines(ifNode, first.startPosition.row, last.endPosition.row), step.length);
  const newTextByFamily: Record<Family, string> = {
    python: `if ${negated(condition, family)}:\n${indent}${step}continue\n${movedUp}`,
    javascript: `if (${negated(condition, family)}) {\n${indent}${step}continue;\n${indent}}\n${movedUp}`,
    ruby: `next unless ${condition.text}\n\n${movedUp}`,
    rust: `if ${negated(condition, family)} {\n${indent}${step}continue;\n${indent}}\n${movedUp}`,
    go: `if ${negated(condition, family)} {\n${indent}${step}continue\n${indent}}\n${movedUp}`,
  };
  const newText = newTextByFamily[family];
  return {
    title: `Skip early with \`${family === "ruby" ? "next" : "continue"}\` so the loop body moves up one level`,
    safety: "safe",
    edits: [{ start: ifNode.startPosition, end: ifNode.endPosition, newText }],
  };
}

/**
 * The fix for code nested too deep at `node`: the outermost merge or early skip on the way from
 * the function down to `node`, since it lifts everything below it by one level.
 */
export function nestingFix(node: CodeNode, language: LanguageSpec, stopTypes: readonly string[]): Fix | undefined {
  const path: CodeNode[] = [];
  for (let current: CodeNode | null = node; current && !stopTypes.includes(current.type); current = current.parent) {
    path.unshift(current);
  }
  for (const candidate of path) {
    const fix = mergeNestedIf(candidate, language) ?? guardClauseInLoop(candidate, language);
    if (fix) {
      return fix;
    }
  }
  return undefined;
}
