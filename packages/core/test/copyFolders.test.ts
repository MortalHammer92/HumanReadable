import { describe, expect, it } from "vitest";
import { byPriority, findCopyFolders, type FileReport } from "../src";

const range = { start: { row: 0, column: 0 }, end: { row: 0, column: 0 } };

function filesIn(folder: string, prints: string[]): Parameters<typeof findCopyFolders>[0][number][] {
  return prints.map((print, position) => {
    const relativePath = `${folder}/file${position}.py`;
    return { relativePath, fingerprints: [[print, { fileName: relativePath, name: "run", range }]] };
  });
}

const CODE = Array.from({ length: 12 }, (_, position) => `code${position}`);

describe("findCopyFolders", () => {
  it("finds a folder that piles up versions of the code, and keeps the code itself", () => {
    const found = findCopyFolders([...filesIn("src", CODE), ...filesIn("versions", [...CODE, ...CODE, ...CODE])]);
    expect(found).toEqual([{ folder: "versions", fileCount: 36, copiedPercent: 100 }]);
  });

  it("finds a backup by its name", () => {
    const found = findCopyFolders([...filesIn("app", CODE), ...filesIn("old_app", CODE)]);
    expect(found.map(({ folder }) => folder)).toEqual(["old_app"]);
  });

  it("does not choose between two equal folders, nor accuse an archive of unique code", () => {
    expect(findCopyFolders([...filesIn("shop", CODE), ...filesIn("site", CODE)])).toEqual([]);
    expect(findCopyFolders([...filesIn("app", CODE), ...filesIn("archive", CODE.map((print) => `${print}-other`))])).toEqual([]);
  });
});

describe("byPriority", () => {
  it("puts first the hard files that change often", () => {
    const file = (fileName: string, changeCount: number, score = 60): FileReport => ({ fileName, changeCount, score, lineTotal: 200, issues: [] });
    const sorted = [file("clean.py", 90, 100), file("forgotten.py", 0), file("cart.test.ts", 30), file("busy.py", 30)].sort(byPriority);
    expect(sorted.map(({ fileName }) => fileName)).toEqual(["busy.py", "cart.test.ts", "forgotten.py", "clean.py"]);
  });
});
