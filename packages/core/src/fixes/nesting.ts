import { walk } from "../syntax";
import type { CodeNode, Fix, LanguageSpec, Point } from "../types";
import { dedentLines } from "./edits";

// Expressions that need parentheses when combined with `and`/`&&` or negated with `not`/`!`.
const LOOSE_EXPRESSIONS = new Set([
  "boolean_operator",
  "conditional_expression",
  "named_expression",
  "lambda",
  "ternary_expression",
  "assignment_expression",
  "sequence_expression",
  "binary",
]);

// Expressions that `!` can be put in front of without parentheses.
const TIGHT_EXPRESSIONS = new Set(["identifier", "member_expression", "call_expression", "subscript_expression", "selector_expression", "field_access", "method_invocation", "variable_name", "member_access_expression", "member_call_expression", "function_call_expression"]);

const LOOP_TYPES = new Set(["for_statement", "for_in_statement", "while_statement", "enhanced_for_statement", "for_each_statement", "foreach_statement"]);
// Ruby loops and blocks (`each do … end`): `next` skips to the next item in all of them.
const RUBY_LOOP_TYPES = new Set(["do_block", "block", "while", "until", "for"]);
const RUBY_LOOP_BODIES = new Set(["body_statement", "block_body", "do"]);
// Blocks of statements in braces: JavaScript, Java, C# and Go call them differently, PHP too.
const BRACE_BLOCKS = new Set(["block", "statement_block", "compound_statement"]);

type Family = "python" | "javascript" | "ruby" | "go";

function familyOf(language: LanguageSpec): Family | undefined {
  if (language.template) {
    // In templates, code is split across tags: moving it around could break the markup.
    return undefined;
  }
  if (language.id === "python" || language.id === "ruby" || language.id === "go") {
    return language.id;
  }
  // Java, C#, PHP and Go share JavaScript's `if (a && b) { … }` and `continue;`.
  return "javascript";
}

/** The condition of an `if`, without the parentheses JavaScript puts around it. */
function conditionOf(ifNode: CodeNode): CodeNode | null {
  const condition = ifNode.childForFieldName("condition");
  // Java wraps the condition in a `condition` node that holds the parentheses.
  if ((condition?.type === "parenthesized_expression" || condition?.type === "condition") && condition.namedChildren.length === 1) {
    return condition.namedChildren[0] ?? null;
  }
  return condition;
}

function needsParentheses(condition: CodeNode): boolean {
  const operator = condition.childForFieldName("operator")?.text ?? "";
  return LOOSE_EXPRESSIONS.has(condition.type) || (condition.type === "binary_expression" && /\|\||\?\?/.test(operator));
}

function grouped(condition: CodeNode): string {
  return needsParentheses(condition) ? `(${condition.text})` : condition.text;
}

function negated(condition: CodeNode, family: Family): string {
  if (family === "python") {
    return `not ${grouped(condition)}`;
  }
  return TIGHT_EXPRESSIONS.has(condition.type) ? `!${condition.text}` : `!(${condition.text})`;
}

function isIf(node: CodeNode | null | undefined): node is CodeNode {
  return node !== null && node !== undefined && (node.type === "if_statement" || node.type === "if");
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
  return block.namedChildren.length === 1 ? (block.namedChildren[0] ?? null) : null;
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
  const both = `${grouped(outerCondition)} ${family === "python" ? "and" : "&&"} ${grouped(innerCondition)}`;
  const bodyLines = dedentLines(fullLines(inner, firstStatement.startPosition.row, innerBody.endPosition.row), shift);
  const newTextByFamily: Record<Family, () => string> = {
    python: () => (bodyOnSameLine ? `if ${both}: ${innerBody.text}` : `if ${both}:\n${bodyLines}`),
    javascript: () => `if (${both}) ${dedentLines(innerBody.text, shift, true)}`,
    go: () => `if ${both} ${dedentLines(innerBody.text, shift, true)}`,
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
  const loop = ifNode.parent && bodyTypes.has(ifNode.parent.type) ? ifNode.parent.parent : null;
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
