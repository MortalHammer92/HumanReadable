import { withSyntaxTree } from "../parser";
import { analyzableSource } from "../template";
import type { CodeNode, Fix, Issue, LanguageSpec, Point, TextEdit } from "../types";

// Statements that must stay at the top of a file, before any constant.
const HEADER_STATEMENTS = new Set([
  "import_statement",
  "import_from_statement",
  "future_import_statement",
  "expression_statement",
  "comment",
]);

export const CONSTANT_NAME = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/;

/** True for the call `require "x"` / `require_relative "x"` that opens Ruby files. */
function isRubyRequire(node: CodeNode): boolean {
  return node.type === "call" && /^require(_relative)?\b/.test(node.text);
}

/** Where a new constant goes: right after the imports and the file's docstring, at the top of the file. */
function insertionRow(root: CodeNode, language: LanguageSpec): number {
  let row = 0;
  for (const statement of root.namedChildren) {
    const isDocstring = statement.type === "expression_statement" && statement.namedChildren[0]?.type === "string";
    const isHeader = (HEADER_STATEMENTS.has(statement.type) && (statement.type !== "expression_statement" || isDocstring)) || isRubyRequire(statement);
    const isImport = language.id !== "python" && statement.type === "import_statement";
    if (!isHeader && !isImport) {
      break;
    }
    row = statement.endPosition.row + 1;
  }
  return row;
}

function declaration(name: string, value: string, language: LanguageSpec): string {
  return language.namingStyle === "camelCase" ? `const ${name} = ${value};` : `${name} = ${value}`;
}

/**
 * Moves a magic number (HR004) into a named constant: declares `NAME = value` at the top of the file
 * and uses the name everywhere the same number appears unnamed in the file. The name comes from the
 * user, so this fix is "structural": it is shown before being applied.
 */
export async function extractConstant(
  source: string,
  language: LanguageSpec,
  issue: Issue,
  constantName: string,
  sameNumberIssues: readonly Issue[],
): Promise<Fix | undefined> {
  if (!CONSTANT_NAME.test(constantName) || language.template) {
    return undefined;
  }
  const lines = source.split("\n");
  const literal = (lines[issue.start.row] ?? "").slice(issue.start.column, issue.end.column);
  const row = await withSyntaxTree(analyzableSource(source, language), language, (root) => insertionRow(root, language));
  const topOfFile: Point = { row, column: 0 };
  // One blank line before the constant (unless it opens the file) and one after it, reusing blank lines already there.
  const separator = row > 0 ? "\n" : "";
  const blankAfter = (lines[row] ?? "").trim() === "" ? "" : "\n";
  const insert: TextEdit = { start: topOfFile, end: topOfFile, newText: `${separator}${declaration(constantName, literal, language)}\n${blankAfter}` };
  const replacements = sameNumberIssues
    .filter((other) => (lines[other.start.row] ?? "").slice(other.start.column, other.end.column) === literal)
    .map((other) => ({ start: other.start, end: other.end, newText: constantName }));
  return { title: `Put ${literal} in the constant ${constantName}`, safety: "structural", edits: [insert, ...replacements] };
}
