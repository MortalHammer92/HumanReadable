// Which files to start with: the hard ones that people keep coming back to cost the most time.
import { pathKey } from "./files";
import { isTestFile } from "./languages";
import type { FileReport, ProjectReport } from "./project";
import { PERFECT_SCORE } from "./score";

// Tests are read less often than the code they check.
const TEST_WEIGHT = 0.4;
// Improving a copy improves nothing: the original comes first.
const COPY_WEIGHT = 0.01;
// Nobody may change a protected file: showing it first would lead nowhere.
const PROTECTED_WEIGHT = 0.001;

/** How often people come across a file: recent changes count, tests and files that nobody may improve count less. */
export function fileReach(file: FileReport): number {
  const frequency = 1 + Math.log2(1 + (file.changeCount ?? 0));
  return frequency * (isTestFile(file.fileName) ? TEST_WEIGHT : 1) * (file.isCopy ? COPY_WEIGHT : 1) * (file.isProtected ? PROTECTED_WEIGHT : 1);
}

/** How much clearer life would get if this file were easy to read: how hard, how long, how often changed. */
export function filePriority(file: FileReport): number {
  const difficulty = (PERFECT_SCORE - file.score) / PERFECT_SCORE;
  return difficulty * Math.sqrt(file.lineTotal) * fileReach(file);
}

export function byPriority(first: FileReport, second: FileReport): number {
  return filePriority(second) - filePriority(first) || first.score - second.score;
}

/** The same report, where each file also says how many recent commits changed it. */
export function withChangeCounts(report: ProjectReport, changesByFile: ReadonlyMap<string, number>): ProjectReport {
  return { ...report, files: report.files.map((file) => ({ ...file, changeCount: changesByFile.get(pathKey(file.fileName)) ?? 0 })) };
}
