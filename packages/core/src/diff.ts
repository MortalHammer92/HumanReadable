/** A unified diff of two versions of a text, to preview a change before applying it. */
export function unifiedDiff(fileName: string, before: string, after: string, context = 2): string {
  const oldLines = before.split("\n");
  const newLines = after.split("\n");
  // Longest common subsequence table: lengths[i][j] = common lines of oldLines[i..] and newLines[j..].
  const lengths = Array.from({ length: oldLines.length + 1 }, () => new Array<number>(newLines.length + 1).fill(0));
  for (let i = oldLines.length - 1; i >= 0; i -= 1) {
    for (let j = newLines.length - 1; j >= 0; j -= 1) {
      const row = lengths[i] as number[];
      row[j] = oldLines[i] === newLines[j] ? (lengths[i + 1]?.[j + 1] ?? 0) + 1 : Math.max(lengths[i + 1]?.[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const operations: { kind: " " | "-" | "+"; text: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      operations.push({ kind: " ", text: oldLines[i] ?? "" });
      i += 1;
      j += 1;
    } else if (i < oldLines.length && (j === newLines.length || (lengths[i + 1]?.[j] ?? 0) >= (lengths[i]?.[j + 1] ?? 0))) {
      // Removed lines are shown before added ones, as in git diff.
      operations.push({ kind: "-", text: oldLines[i] ?? "" });
      i += 1;
    } else {
      operations.push({ kind: "+", text: newLines[j] ?? "" });
      j += 1;
    }
  }
  const keep = operations.map((operation, index) =>
    operations.slice(Math.max(0, index - context), index + context + 1).some((near) => near.kind !== " "),
  );
  const shown = operations.flatMap((operation, index) => (keep[index] ? [`${operation.kind}${operation.text}`] : index > 0 && keep[index - 1] ? ["@@"] : []));
  return shown.length === 0 ? "" : [`--- ${fileName}`, `+++ ${fileName}`, ...shown].join("\n");
}
