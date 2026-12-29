import * as path from "node:path";
import { balancedBlock } from "./markupBalance";
import { addToList, listOthers, type SourceFile } from "./duplicates";
import type { Issue, TextEdit } from "./types";

export const DUPLICATE_MARKUP_RULE_ID = "HR104";
// A repeated block shorter than this is too small to be worth a partial.
export const MIN_PARTIAL_LINES = 4;
export const PARTIAL_NAME = /^[a-z][a-z0-9_]*$/;

/** One copy of a repeated block of lines in a view. */
export interface MarkupCopy {
  fileName: string;
  /** First and last rows of the block (zero-based, inclusive). */
  firstRow: number;
  lastRow: number;
}

function normalizedLines(file: SourceFile): string[] {
  return file.source.split("\n").map((line) => line.trim());
}

function sameBlock(first: MarkupCopy, second: MarkupCopy): boolean {
  return first.fileName === second.fileName && first.firstRow === second.firstRow;
}

/** True when `inner` lies inside `outer` in the same file. */
function isInside(inner: MarkupCopy, outer: MarkupCopy): boolean {
  return inner.fileName === outer.fileName && inner.firstRow >= outer.firstRow && inner.lastRow <= outer.lastRow && !sameBlock(inner, outer);
}

/** Keeps only the blocks that are not part of a longer repeated block. */
function withoutInnerBlocks(groups: readonly MarkupCopy[][]): MarkupCopy[][] {
  const all = groups.flat();
  return groups.filter((group) => !group.some((copy) => all.some((other) => isInside(copy, other))));
}

/**
 * Finds blocks of at least MIN_PARTIAL_LINES lines (blank lines excluded at the edges) that appear
 * in several places of the views, comparing lines without their indentation. Returns one group of
 * copies per repeated block, longest blocks first.
 */
export function findRepeatedMarkup(views: readonly SourceFile[]): MarkupCopy[][] {
  const linesByFile = new Map(views.map((view) => [view.fileName, normalizedLines(view)]));
  const startsByWindow = new Map<string, { fileName: string; row: number }[]>();
  for (const [fileName, lines] of linesByFile) {
    for (let row = 0; row + MIN_PARTIAL_LINES <= lines.length; row += 1) {
      const window = lines.slice(row, row + MIN_PARTIAL_LINES);
      if (window.some((line) => line === "")) {
        continue;
      }
      const key = window.join("\n");
      addToList(startsByWindow, key, { fileName, row });
    }
  }
  const groups: MarkupCopy[][] = [];
  for (const starts of startsByWindow.values()) {
    if (starts.length < 2) {
      continue;
    }
    // Grow the block while every copy keeps the same next line.
    let length = MIN_PARTIAL_LINES;
    const lineAt = (start: { fileName: string; row: number }, offset: number): string | undefined => linesByFile.get(start.fileName)?.[start.row + offset];
    while (starts.every((start) => lineAt(start, length) !== undefined && lineAt(start, length) !== "" && lineAt(start, length) === lineAt(starts[0]!, length))) {
      length += 1;
    }
    groups.push(starts.map((start) => ({ fileName: start.fileName, firstRow: start.row, lastRow: start.row + length - 1 })));
  }
  // Two copies of the end of a page share only closing tags: what is left must stand on its own in a partial.
  const whole = withoutInnerBlocks(groups).flatMap((group) => {
    const [first] = group as [MarkupCopy];
    const block = balancedBlock((linesByFile.get(first.fileName) ?? []).slice(first.firstRow, first.lastRow + 1), MIN_PARTIAL_LINES);
    return block ? [group.map((copy) => ({ ...copy, firstRow: copy.firstRow + block.first, lastRow: copy.firstRow + block.last }))] : [];
  });
  const distinct = new Map(whole.map((group) => [group.map((copy) => `${copy.fileName}:${copy.firstRow}`).join("|"), group]));
  return withoutInnerBlocks([...distinct.values()])
    .sort((first, second) => (second[0]!.lastRow - second[0]!.firstRow) - (first[0]!.lastRow - first[0]!.firstRow));
}

/** HR104 duplicate-markup issues: one per copy of each repeated block, pointing to the other copies. */
export function duplicateMarkupIssues(views: readonly SourceFile[]): Map<string, Issue[]> {
  const issuesByFile = new Map<string, Issue[]>();
  for (const group of findRepeatedMarkup(views)) {
    for (const copy of group) {
      const others = listOthers(group, copy, (other) => `${path.basename(other.fileName)} (line ${other.firstRow + 1})`);
      const lineTotal = copy.lastRow - copy.firstRow + 1;
      const issue: Issue = {
        ruleId: DUPLICATE_MARKUP_RULE_ID,
        ruleName: "duplicate-markup",
        severity: "warning",
        message: `These ${lineTotal} lines are repeated in ${others}. Move them into a partial and render it from every place.`,
        start: { row: copy.firstRow, column: 0 },
        end: { row: copy.lastRow, column: Number.MAX_SAFE_INTEGER },
      };
      addToList(issuesByFile, copy.fileName, issue);
    }
  }
  return issuesByFile;
}

export interface PartialExtraction {
  /** The new partial file and its content. */
  partialFile: string;
  partialSource: string;
  /** Edits for each view that held a copy. */
  editsByFile: Map<string, TextEdit[]>;
}

/** The path Rails' `render` expects: relative to app/views, without the underscore and the extensions. */
function renderPath(partialFolder: string, name: string): string {
  // Windows accepts both separators.
  const parts = partialFolder.split(/[\\/]/);
  const viewsIndex = parts.lastIndexOf("views");
  const inViews = viewsIndex >= 0 ? parts.slice(viewsIndex + 1) : [];
  return [...inViews, name].join("/");
}

// Ruby code of the ERB tags in a block of markup.
const ERB_CODE = /<%[=-]?([\s\S]*?)-?%>/g;
// A local variable used as a receiver: `product.name`, not `@product.name` nor `link.to_s.size`'s `to_s`.
const RECEIVER = /(?<![@\w.:])([a-z_][a-z0-9_]*)\./g;

/** Local variables the block uses: a partial only sees the ones passed to `render`. */
function localsUsed(block: readonly string[]): string[] {
  const code = [...block.join("\n").matchAll(ERB_CODE)].map(([, inside]) => inside ?? "").join("\n");
  return [...new Set([...code.matchAll(RECEIVER)].map(([, name]) => name ?? ""))].filter((name) => name !== "");
}

/**
 * Moves a repeated block into the partial `_<name>.html.erb`, next to the first copy, and replaces
 * every copy with `<%= render "folder/name", local: local %>` at the copy's indentation, passing
 * the local variables the block uses.
 */
export function extractPartial(group: readonly MarkupCopy[], name: string, sourcesByFile: ReadonlyMap<string, string>): PartialExtraction | undefined {
  const [first] = group;
  const firstLines = first ? sourcesByFile.get(first.fileName)?.split("\n") : undefined;
  if (!first || !firstLines || !PARTIAL_NAME.test(name)) {
    return undefined;
  }
  const block = firstLines.slice(first.firstRow, first.lastRow + 1);
  const indent = Math.min(...block.map((line) => /^ */.exec(line)?.[0].length ?? 0));
  const partialFolder = path.dirname(first.fileName);
  const partialFile = path.join(partialFolder, `_${name}.html.erb`);
  const locals = localsUsed(block).map((local) => `, ${local}: ${local}`).join("");
  const call = `<%= render "${renderPath(partialFolder, name)}"${locals} %>`;
  const editsByFile = new Map<string, TextEdit[]>();
  for (const copy of group) {
    const copyIndent = /^ */.exec(sourcesByFile.get(copy.fileName)?.split("\n")[copy.firstRow] ?? "")?.[0] ?? "";
    const edit: TextEdit = { start: { row: copy.firstRow, column: 0 }, end: { row: copy.lastRow + 1, column: 0 }, newText: `${copyIndent}${call}\n` };
    editsByFile.set(copy.fileName, [...(editsByFile.get(copy.fileName) ?? []), edit]);
  }
  return { partialFile, partialSource: `${block.map((line) => line.slice(indent)).join("\n")}\n`, editsByFile };
}
