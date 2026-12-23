import { walk } from "../syntax";
import type { CodeNode, Fix, Issue, LanguageSpec, Rule } from "../types";
import { splitWords } from "./vagueName";

export const REDUNDANT_COMMENT_RULE_ID = "HR005";
const MAX_REDUNDANT_COMMENT_WORDS = 6;
const MIN_WORDS = 2;

// Small words that carry no information of their own in a comment.
const FILLER_WORDS = new Set([
  "a", "an", "and", "at", "be", "by", "current", "given", "here", "in", "is", "it", "its", "new",
  "now", "of", "on", "or", "our", "the", "then", "this", "that", "to", "value", "var", "variable", "we", "with",
]);

// Words showing that a comment explains *why*, which is exactly what comments are for.
const WHY_WORDS = new Set([
  "avoid", "because", "ensure", "fixme", "hack", "important", "note", "otherwise", "prevent", "since",
  "so", "todo", "warning", "why", "workaround", "xxx",
]);

// Markers for tools (linters, type checkers…): such comments are instructions, not explanations.
const TOOL_MARKERS = /(noqa|nolint|noinspection|rubocop|phpstan|psalm|phpcs|swiftlint|ktlint|clang-|mypy|isort|fmt:|go:|\+build|typed:|frozen_string|region\b|cspell|sourcemap|pylint|eslint|prettier|@ts-|type:|istanbul|nosec|pragma|http|https|coding[:=]|shellcheck|fallthrough|mark:|^[-/!#*=])/i;
// `# '{}tag' == 'tag'`: an example of the value says more than the code.
const CODE_IN_COMMENT = /[=<>{}[\]\\"']/;
// What such a line starts gets documentation above it, even when the documentation is short.
const DECLARATION = /^(export |default |public |private |protected |internal |static |async |abstract |final |open |override |pub(\(\w+\))? )*(def|class|module|func|function|fn|fun|interface|struct|enum|trait|protocol|type|impl)\b/;
// Lists and tables of values: a comment there names a group of lines.
const COLLECTION = /^(list|tuple|set|dictionary|array|object|hash|literal_value|initializer_list|array_initializer|collection_literal)$/;

// A Map, not an object: looking up the word "constructor" in an object finds JavaScript's own function.
const NUMBER_WORDS = new Map([["0", "zero"], ["1", "one"], ["2", "two"], ["10", "ten"], ["100", "hundred"]]);

// What a line of code "says" with its operators and keywords, in the words a comment would use.
const CODE_PATTERNS: [RegExp, string[]][] = [
  [/\+=\s*1\b|\+\+/, ["increment", "increase", "add", "one"]],
  [/-=\s*1\b|--/, ["decrement", "decrease", "subtract", "one"]],
  [/\+=/, ["add", "increase"]],
  [/-=/, ["subtract", "decrease", "remove"]],
  [/^\s*return\b/, ["return"]],
  [/^\s*(for|while)\b|\.(forEach|map|each)\b/, ["loop", "iterate", "each", "over", "through", "every"]],
  [/^\s*(if|elif|else if)\b/, ["check", "if", "whether"]],
  [/[^=!<>]=[^=]/, ["set", "assign", "store", "save", "initialize", "init", "create", "declare", "calculate", "compute"]],
  [/^\s*(def|function|async)\b|=>/, ["function", "define", "method"]],
  [/^\s*class\b/, ["class", "define"]],
  [/^\s*(import|from)\b|\brequire\(/, ["import", "load"]],
  [/\.(append|push|add|insert)\(/, ["add", "append", "push", "insert"]],
  [/\w\(/, ["call"]],
  [/\bprint\(|console\.log/, ["print", "log", "display", "show"]],
  [/^\s*del\b|\.(remove|pop|delete)\(|\bdelete\b/, ["delete", "remove"]],
  [/^\s*try\b/, ["try"]],
  [/\b(except|catch)\b/, ["catch", "handle", "error"]],
  [/\bnew\s/, ["create", "new"]],
  [/\bopen\(/, ["open"]],
];

/** Reduces simple English endings so that "returns", "returned" and "returning" all become "return". */
function stem(word: string): string {
  return word.replace(/(ing|ed|es|s)$/, "") || word;
}

/** The words a reader gets from a line of code: its names, its numbers and what its operators do. */
function wordsOfCode(code: string): Set<string> {
  const words = new Set<string>();
  for (const token of code.match(/[A-Za-z_][A-Za-z0-9_]*|\d+/g) ?? []) {
    const numberWord = NUMBER_WORDS.get(token);
    if (numberWord) {
      words.add(numberWord);
    }
    for (const word of splitWords(token)) {
      words.add(stem(word));
    }
  }
  for (const [pattern, patternWords] of CODE_PATTERNS) {
    if (pattern.test(code)) {
      patternWords.forEach((word) => words.add(stem(word)));
    }
  }
  return words;
}

/** The code a comment talks about: the rest of its own line, or else the next line of code. */
function commentedCode(comment: CodeNode, lines: string[], language: LanguageSpec): string | undefined {
  const ownLine = lines[comment.startPosition.row] ?? "";
  const before = ownLine.slice(0, comment.startPosition.column);
  if (before.trim() !== "") {
    return before;
  }
  for (let row = comment.endPosition.row + 1; row < lines.length; row += 1) {
    const line = (lines[row] ?? "").trim();
    if (line !== "" && !line.startsWith(language.lineCommentPrefix)) {
      return line;
    }
  }
  return undefined;
}

/** True when a line holds nothing but a one-line comment. */
function isCommentOnlyLine(line: string | undefined, language: LanguageSpec): boolean {
  return (line ?? "").trim().startsWith(language.lineCommentPrefix);
}

/** The last row of the comment block that starts at `comment` (comment-only lines in a row). */
function lastRowOfBlock(comment: CodeNode, lines: string[], language: LanguageSpec): number {
  let row = comment.startPosition.row;
  while (isCommentOnlyLine(lines[row + 1], language)) {
    row += 1;
  }
  return row;
}

/** Deletes the comment: whole lines for a comment on its own lines, else the end of the code line. */
function deletionFix(comment: CodeNode, lines: string[], language: LanguageSpec): Fix {
  const row = comment.startPosition.row;
  const before = (lines[row] ?? "").slice(0, comment.startPosition.column);
  const onItsOwnLines = before.trim() === "";
  const edit = onItsOwnLines
    ? { start: { row, column: 0 }, end: { row: lastRowOfBlock(comment, lines, language) + 1, column: 0 }, newText: "" }
    : { start: { row, column: before.trimEnd().length }, end: comment.endPosition, newText: "" };
  return { title: "Remove the comment that repeats the code", safety: "safe", edits: [edit] };
}

/**
 * The full text of a comment block that starts with this comment: several comment lines in a row
 * are one explanation. Returns undefined for the later lines of a block, which are judged with the first.
 */
function commentBlockText(comment: CodeNode, lines: string[], language: LanguageSpec): string | undefined {
  const row = comment.startPosition.row;
  const startsItsLine = (lines[row] ?? "").trim().startsWith(language.lineCommentPrefix);
  if (startsItsLine && isCommentOnlyLine(lines[row - 1], language)) {
    return undefined;
  }
  const blockLines = [comment.text];
  for (let next = row + 1; startsItsLine && isCommentOnlyLine(lines[next], language); next += 1) {
    blockLines.push((lines[next] ?? "").trim());
  }
  return blockLines.map((line) => line.slice(language.lineCommentPrefix.length)).join(" ");
}

/** True when every word of the comment is already said by the code, so the comment adds nothing. */
export function repeatsCode(commentText: string, code: string): boolean {
  if (TOOL_MARKERS.test(commentText) || CODE_IN_COMMENT.test(commentText)) {
    return false;
  }
  const commentWords = (commentText.toLowerCase().match(/[a-z]+|\d+/g) ?? [])
    .map((word) => NUMBER_WORDS.get(word) ?? word)
    .filter((word) => !FILLER_WORDS.has(word));
  if (commentWords.length === 0 || commentWords.length > MAX_REDUNDANT_COMMENT_WORDS) {
    return false;
  }
  if (commentWords.some((word) => WHY_WORDS.has(word))) {
    return false;
  }
  const codeWords = wordsOfCode(code);
  const nameWords = new Set(
    (code.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []).flatMap((token) => splitWords(token).map(stem)),
  );
  if (commentWords.length < MIN_WORDS && !commentText.trim().includes(" ")) {
    // A single word is a title for the lines below, not a sentence about them.
    return false;
  }
  const stems = commentWords.map(stem);
  // At least one word must name something in the code: "# loop" alone is too thin to judge.
  return stems.every((word) => codeWords.has(word)) && stems.some((word) => nameWords.has(word));
}

/**
 * HR005 redundant-comment: flags comments that only repeat the code next to them, like
 * `# increment i` above `i += 1`. Such comments add reading time without adding information,
 * and they drift away from the code when it changes. Comments that explain *why*, doc comments,
 * block comments and instructions for tools are never reported.
 */
export function createRedundantCommentRule(): Rule {
  return {
    id: REDUNDANT_COMMENT_RULE_ID,
    name: "redundant-comment",
    description: "Comments should explain why, not repeat what the code already says.",
    check(root, { language }) {
      const issues: Issue[] = [];
      const lines = root.text.split("\n");
      for (const node of walk(root)) {
        if (!language.commentTypes.includes(node.type) || !node.text.startsWith(language.lineCommentPrefix)) {
          continue;
        }
        const text = commentBlockText(node, lines, language);
        const code = commentedCode(node, lines, language);
        if (text === undefined || code === undefined || DECLARATION.test(code.trim()) || COLLECTION.test(node.parent?.type ?? "") || !repeatsCode(text, code)) {
          continue;
        }
        issues.push({
          ruleId: REDUNDANT_COMMENT_RULE_ID,
          ruleName: "redundant-comment",
          severity: "info",
          message:
            "This comment only repeats what the code already says. Remove it, " +
            "or replace it with the reason behind the code (why, not what).",
          start: node.startPosition,
          end: node.endPosition,
          fix: language.template ? undefined : deletionFix(node, lines, language),
        });
      }
      return issues;
    },
  };
}
