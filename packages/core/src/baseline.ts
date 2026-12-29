// A picture of the project on a given day: from then on, only what was added since then can be shown.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { countIdentities, issuesBeyond } from "./addedIssues";
import type { FileReport, ProjectReport } from "./project";
import { fileScore, projectScore } from "./score";

/** At the root of the project, to be committed: the whole team and the CI then compare with the same day. */
export const BASELINE_FILE = ".humanreadable-baseline.json";
const BASELINE_FORMAT = 1;

export interface Baseline {
  format: number;
  /** ISO date of the picture. */
  takenAt: string;
  score: number;
  issueTotal: number;
  /** For each file, how many issues of each kind there were. */
  files: Record<string, Record<string, number>>;
}

function relativePath(root: string, fileName: string): string {
  return path.relative(root, fileName).split(path.sep).join("/");
}

export async function saveBaseline(root: string, report: ProjectReport, takenAt: Date): Promise<Baseline> {
  const counted = report.files.map((file) => [relativePath(root, file.fileName), Object.fromEntries(countIdentities(file.issues))] as const);
  const baseline: Baseline = {
    format: BASELINE_FORMAT,
    takenAt: takenAt.toISOString(),
    score: report.score,
    issueTotal: report.issueTotal,
    files: Object.fromEntries(counted.sort(([first], [second]) => first.localeCompare(second))),
  };
  // One line per file, so that git merges two updates easily.
  const lines = Object.entries(baseline.files).map(([name, counts]) => `    ${JSON.stringify(name)}: ${JSON.stringify(counts)}`);
  const { files: _written, ...heading } = baseline;
  const start = JSON.stringify(heading, null, 2).replace(/\n\}$/, "");
  await fs.writeFile(path.join(root, BASELINE_FILE), `${start},\n  "files": {\n${lines.join(",\n")}\n  }\n}\n`);
  return baseline;
}

/** The picture of the project, or undefined when none was taken or it cannot be read. */
export async function readBaseline(root: string): Promise<Baseline | undefined> {
  try {
    const saved = JSON.parse(await fs.readFile(path.join(root, BASELINE_FILE), "utf8")) as Baseline;
    return saved.format === BASELINE_FORMAT && typeof saved.files === "object" ? saved : undefined;
  } catch {
    return undefined;
  }
}

/** The same report with only the issues added since the picture. A file that did not exist then counts as a whole. */
export function onlyNewIssues(root: string, report: ProjectReport, baseline: Baseline): ProjectReport {
  const files = report.files.map((file): FileReport => {
    // A file can be named like a property that every object has, such as "constructor".
    const name = relativePath(root, file.fileName);
    const known = Object.hasOwn(baseline.files, name) ? new Map(Object.entries(baseline.files[name] ?? {})) : new Map<string, number>();
    const issues = issuesBeyond(known, file.issues);
    return { ...file, issues, score: fileScore(issues, file.lineTotal) };
  });
  return { ...report, files, score: projectScore(files), issueTotal: files.reduce((sum, file) => sum + file.issues.length, 0) };
}
