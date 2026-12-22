// The diagnosis as files that any AI agent can read by itself, without a person copying anything.
import * as path from "node:path";
import { instructionFor } from "./agent";
import type { FileReport, ProjectReport } from "./project";
import { projectScore } from "./score";
import type { Issue } from "./types";

export const DIAGNOSIS_FOLDER = ".humanreadable";
export const DIAGNOSIS_FILE = "diagnosis.md";
export const ISSUE_LIST_FILE = "issues.tsv";

// Enough to start working; the full list is in the other file.
const DETAILED_FILES = 25;
const ISSUES_PER_FILE = 15;
const LISTED_FOLDERS = 20;
// About 8 MB: still quick to search.
const MAX_LISTED_ISSUES = 50_000;

const GUIDE = `This file is written by HumanReadable, a tool that finds code that is hard for people to read. It is
updated each time the project is analyzed. It gives opinions on readability, not bugs.

- Every issue is in \`${DIAGNOSIS_FOLDER}/${ISSUE_LIST_FILE}\`, one per line: file, line, rule, "automatic" when HumanReadable
  can fix it by itself, and the problem. Search it for a path to see what concerns one file.
- What a program does must stay exactly the same. The project's tests are the proof; without tests, small steps are safer.
- Names used outside a file, texts shown to users and stored data are not only a matter of style: changing them can break something.
- Some issues are choices of the project (generated code, archives, expected values in tests). The person can leave folders
  out with \`"ignore": ["folder/"]\` in \`.humanreadable.json\`.`;

/** The first statement of a message, enough to know what is wrong. */
export function firstStatement(message: string): string {
  return message.split(/\. |: (?![^(]*\))/)[0] ?? message;
}

function relativePath(root: string, fileName: string): string {
  return path.relative(root, fileName).split(path.sep).join("/");
}

function worstFirst(files: readonly FileReport[]): FileReport[] {
  return files.filter((file) => file.issues.length > 0).sort((first, second) => first.score - second.score || second.issues.length - first.issues.length);
}

function ruleSection(files: readonly FileReport[]): string {
  const issues = files.flatMap((file) => file.issues);
  const counts = new Map<string, { name: string; count: number }>();
  for (const issue of issues) {
    const rule = counts.get(issue.ruleId) ?? { name: issue.ruleName, count: 0 };
    rule.count += 1;
    counts.set(issue.ruleId, rule);
  }
  const rows = [...counts].sort(([, first], [, second]) => second.count - first.count);
  const lines = rows.map(([ruleId, { name, count }]) => `| ${ruleId} ${name} | ${count} | ${instructionFor(ruleId)} |`);
  return ["## Kinds of issues", "", "| Rule | Issues | What to do |", "|---|---|---|", ...lines].join("\n");
}

function folderSection(root: string, files: readonly FileReport[]): string {
  const folders = new Map<string, FileReport[]>();
  for (const file of files) {
    const [first = "", ...rest] = relativePath(root, file.fileName).split("/");
    const folder = rest.length > 0 ? `${first}/` : "(project root)";
    folders.set(folder, [...(folders.get(folder) ?? []), file]);
  }
  const rows = [...folders]
    .map(([folder, inside]) => ({ folder, score: projectScore(inside), fileCount: inside.length, issueCount: inside.reduce((sum, file) => sum + file.issues.length, 0) }))
    .sort((first, second) => second.issueCount - first.issueCount)
    .slice(0, LISTED_FOLDERS);
  const lines = rows.map((row) => `| ${row.folder} | ${row.score}/100 | ${row.fileCount} | ${row.issueCount} |`);
  return ["## Folders, most issues first", "", "| Folder | Score | Files | Issues |", "|---|---|---|---|", ...lines].join("\n");
}

function issueLine(issue: Issue): string {
  return `- Line ${issue.start.row + 1}, ${issue.ruleId}: ${firstStatement(issue.message)}`;
}

function fileSection(root: string, file: FileReport): string {
  const shown = file.issues.slice(0, ISSUES_PER_FILE).map(issueLine);
  const left = file.issues.length - shown.length;
  return [`### ${relativePath(root, file.fileName)} (${file.score}/100, issues: ${file.issues.length})`, ...shown, ...(left > 0 ? [`- And ${left} more.`] : [])].join("\n");
}

function issueRow(root: string, file: FileReport, issue: Issue): string {
  const problem = firstStatement(issue.message).replace(/\s+/g, " ");
  return [relativePath(root, file.fileName), issue.start.row + 1, `${issue.ruleId} ${issue.ruleName}`, issue.fix?.safety === "safe" ? "automatic" : "", problem].join("\t");
}

export interface Diagnosis {
  /** Content of diagnosis.md: the summary, the rules and the files to start with. */
  summary: string;
  /** Content of issues.tsv: one line per issue. */
  issueList: string;
}

export function buildDiagnosis(root: string, report: ProjectReport, updatedAt: Date): Diagnosis {
  const ordered = worstFirst(report.files);
  const rows = ordered.flatMap((file) => file.issues.map((issue) => issueRow(root, file, issue)));
  const listed = rows.slice(0, MAX_LISTED_ISSUES);
  const limit = rows.length > listed.length ? ` The list holds the first ${listed.length}, from the files with the lowest scores.` : "";
  const summary = [
    `# Readability of ${path.basename(root)}: ${report.score}/100`,
    `Updated ${updatedAt.toISOString()}. ${report.files.length} files, ${report.issueTotal} issues, ${report.skipped.length} generated or very large files left out.${limit}`,
    GUIDE,
    ruleSection(report.files),
    folderSection(root, report.files),
    "## Files with the lowest scores",
    ...ordered.slice(0, DETAILED_FILES).map((file) => fileSection(root, file)),
  ].join("\n\n");
  return { summary: `${summary}\n`, issueList: `${["file\tline\trule\tfix\tproblem", ...listed].join("\n")}\n` };
}
