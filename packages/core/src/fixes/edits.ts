import type { Fix, Point, TextEdit } from "../types";

/** Converts a row/column position into an index in the text. A row past the last line means "the end". */
function toOffset(text: string, lineStarts: readonly number[], point: Point): number {
  const lineStart = lineStarts[point.row];
  return lineStart === undefined ? text.length : Math.min(lineStart + point.column, text.length);
}

function lineStartsOf(text: string): number[] {
  const starts = [0];
  for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) {
    starts.push(index + 1);
  }
  return starts;
}

function comparePoints(first: Point, second: Point): number {
  return first.row - second.row || first.column - second.column;
}

/** True when two fixes touch the same text: applying both at once could corrupt the code. */
function overlaps(first: Fix, second: Fix): boolean {
  return first.edits.some((editA) =>
    second.edits.some((editB) => comparePoints(editA.start, editB.end) < 0 && comparePoints(editB.start, editA.end) < 0),
  );
}

/** Keeps the fixes that do not touch each other, in reading order. The others wait for the next pass. */
export function compatibleFixes(fixes: readonly Fix[]): Fix[] {
  const chosen: Fix[] = [];
  for (const fix of fixes) {
    if (!chosen.some((other) => overlaps(fix, other))) {
      chosen.push(fix);
    }
  }
  return chosen;
}

/**
 * Applies edits that do not overlap. Later edits are applied first so earlier positions stay valid.
 * New lines get the file's own line endings, so a Windows file (CRLF) stays a Windows file.
 */
export function applyEdits(text: string, edits: readonly TextEdit[]): string {
  const lineStarts = lineStartsOf(text);
  const ordered = [...edits].sort((first, second) => comparePoints(second.start, first.start));
  const windowsLines = text.includes("\r\n");
  let updated = text;
  for (const edit of ordered) {
    const start = toOffset(text, lineStarts, edit.start);
    const end = toOffset(text, lineStarts, edit.end);
    updated = updated.slice(0, start) + (windowsLines ? edit.newText.replace(/\r?\n/g, "\r\n") : edit.newText) + updated.slice(end);
  }
  return updated;
}

/** Removes up to `amount` spaces at the start of each line (used when code moves up a level). */
export function dedentLines(text: string, amount: number, keepFirstLine = false): string {
  if (amount <= 0) {
    return text;
  }
  // Tree-sitter counts a tab as one column, so up to `amount` spaces or tabs are removed.
  const leading = new RegExp(`^[ \t]{0,${amount}}`);
  return text
    .split("\n")
    .map((line, index) => (keepFirstLine && index === 0 ? line : line.replace(leading, "")))
    .join("\n");
}
