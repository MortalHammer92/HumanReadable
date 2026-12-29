// The diagnosis as files that any AI agent can read by itself, without a person copying anything.
import * as path from "node:path";
import { instructionFor } from "./agent";
import type { FileReport, ProjectReport } from "./project";
import { commonCauses } from "./causes";
import { nextSteps } from "./nextSteps";
import { byPriority } from "./priority";
import { projectScore } from "./score";
import type { Issue } from "./types";

export const DIAGNOSIS_FOLDER = ".humanreadable";
export const DIAGNOSIS_FILE = "diagnosis.md";
export const ISSUE_LIST_FILE = "issues.tsv";
export const BRIEF_FILE = "brief.md";

// Enough to start working; the full list is in the other file.
const DETAILED_FILES = 25;
const ISSUES_PER_FILE = 15;
// Given to agents at the start of each session: long enough to choose where to look, short enough to be free.
const BRIEF_FILES = 8;
const LISTED_FOLDERS = 20;
const LISTED_STEPS = 10;
const LISTED_CAUSES = 12;
const LISTED_PROTECTED_FILES = 40;
// About 8 MB: still quick to search.
const MAX_LISTED_ISSUES = 50_000;

const GUIDE = `This file is written by HumanReadable, a tool that finds code that is hard for people to read. It is
updated each time the project is analyzed. It gives opinions on readability, not bugs.

- Every issue is in \`${DIAGNOSIS_FOLDER}/${ISSUE_LIST_FILE}\`, one per line: file, line, rule, "automatic" when HumanReadable
  can fix it by itself, and the problem. Search it for a path to see what concerns one file.
- \`node ${DIAGNOSIS_FOLDER}/run.cjs guide\` says how to read the project: where it starts, what the rest relies on, what each folder is for.
- What a program does must stay exactly the same. The project's tests are the proof; without tests, small steps are safer.
- Names used outside a file, texts shown to users and stored data are not only a matter of style: changing them can break something.
- Some issues are choices of the project (generated code, archives, expected values in tests). The person can leave folders
  out with \`"ignore": ["folder/"]\` in \`.humanreadable.json\`.`;

const REVIEW_GUIDE = `## When the person asks what HumanReadable says, or for a diagnosis

Change no file yet: the person reads the diagnosis first, then decides.

1. Read this file, then open the first files of the list "Files to improve first" to judge by yourself. The tool counts;
   you can tell what really makes this project hard to follow from what is only a detail or a choice.
2. Answer in the language of the person, in plain words, without copying the tables:
   - the state of the project in two or three sentences;
   - what matters: three to five subjects at most, the most useful first. For each one, the files, why it slows a reader down,
     what you would do, and what could break;
   - what you would leave alone, and why: copies, tests, generated code, names that follow a custom.
3. End with a choice: which subjects to correct, starting with the one you advise. Then wait for the answer.`;

const CORRECTION_GUIDE = `## When the person decides to make the corrections

1. Take what the person chose, or the files they name, or else the first five of the list "Files to improve first". Leave copies alone.
   If git shows changes that are not committed yet in these files, ask before touching them.
2. \`node ${DIAGNOSIS_FOLDER}/run.cjs fix <files>\` applies the automatic fixes: comments, local names, nesting. Each one is
   checked to keep what the program does. (It needs Node.js; without it, make them by hand.)
3. Make the other corrections by hand, with the table "Kinds of issues". When a name, a number or a long function is clearer
   as it is, leave it: 100/100 is not the goal.
4. \`node ${DIAGNOSIS_FOLDER}/run.cjs scan <files>\` says what is left. Then run the tests of the project.
5. \`node ${DIAGNOSIS_FOLDER}/run.cjs review\` lists the texts, numbers, calls and comparisons that changed, and the names that are gone
   but still used. Explain each one, or undo it. Another session, or another AI, can review the batch from the same command.
6. Say in a few words what changed, what was left and why, and ask before going on with the next files.`;

/** The first statement of a message, enough to know what is wrong. */
export function firstStatement(message: string): string {
  return message.split(/\. |: (?![^(]*\))/)[0] ?? message;
}

function relativePath(root: string, fileName: string): string {
  return path.relative(root, fileName).split(path.sep).join("/");
}

function toImproveFirst(files: readonly FileReport[]): FileReport[] {
  return files.filter((file) => file.issues.length > 0 && !file.isProtected).sort(byPriority);
}

function changesOf(file: FileReport): string {
  return file.changeCount ? `, changed ${file.changeCount} times recently` : "";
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

/** A goal that fits in one sitting, before the long lists. */
function stepSection(root: string, report: ProjectReport): string {
  const steps = nextSteps(report.files, LISTED_STEPS);
  const lines = steps.map(({ file, issue }, position) => `${position + 1}. ${relativePath(root, file.fileName)}:${issue.start.row + 1}, ${issue.ruleId}: ${firstStatement(issue.message)}`);
  return [`## The ${steps.length} corrections that would help readers the most`, "", ...lines].join("\n");
}

/** One decision of the person settles many issues at once. */
function causeSection(report: ProjectReport): string {
  const causes = commonCauses(report.files, LISTED_CAUSES);
  const lines = causes.map(({ ruleId, subject, count, fileCount }) => `- \`${subject}\`: ${count} times in ${fileCount} files (${ruleId})`);
  const advice = "Ask the person whether each one is clear for them. If it is, add it to `allowedNames` or `allowedNumbers` in `.humanreadable.json`; if not, rename it.";
  return ["## Names and numbers that come back the most", "", ...(lines.length > 0 ? [advice, "", ...lines] : ["None."])].join("\n");
}

function issueLine(issue: Issue): string {
  return `- Line ${issue.start.row + 1}, ${issue.ruleId}: ${firstStatement(issue.message)}`;
}

function fileSection(root: string, file: FileReport): string {
  const shown = file.issues.slice(0, ISSUES_PER_FILE).map(issueLine);
  const left = file.issues.length - shown.length;
  return [`### ${relativePath(root, file.fileName)} (${file.score}/100, issues: ${file.issues.length}${changesOf(file)})`, ...shown, ...(left > 0 ? [`- And ${left} more.`] : [])].join("\n");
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
  /** Content of brief.md: a few lines for the start of a session. */
  brief: string;
}

/** Agents must not spend their time on backups, nor change them by mistake. */
function copyNote(report: ProjectReport): string[] {
  const folders = (report.copyFolders ?? []).map(({ folder, copiedPercent }) => `${folder}/ (${copiedPercent}%)`);
  return folders.length > 0 ? [`Folders that seem to only hold copies of the rest: ${folders.join(", ")}.`] : [];
}

/** Some files are checked by others, byte by byte: an improvement would break more than it helps. */
function protectedNote(root: string, report: ProjectReport): string[] {
  const names = report.files.filter((file) => file.isProtected).map((file) => relativePath(root, file.fileName));
  if (names.length === 0) {
    return [];
  }
  const listed = names.slice(0, LISTED_PROTECTED_FILES).join(", ");
  const left = names.length > LISTED_PROTECTED_FILES ? ` and ${names.length - LISTED_PROTECTED_FILES} more` : "";
  return [`Protected files, never to be changed (setting "protected" in \`.humanreadable.json\`): ${listed}${left}.`];
}

function buildBrief(root: string, report: ProjectReport, ordered: readonly FileReport[]): string {
  const files = ordered
    .slice(0, BRIEF_FILES)
    .map((file) => `- ${relativePath(root, file.fileName)}: ${file.score}/100, issues: ${file.issues.length}${changesOf(file)}`);
  return [
    `HumanReadable, a readability checker, keeps a diagnosis of this project (${report.score}/100, ${report.issueTotal} issues).`,
    `Details, with what to do about each issue: ${DIAGNOSIS_FOLDER}/${DIAGNOSIS_FILE}. One line per issue, to search by file: ${DIAGNOSIS_FOLDER}/${ISSUE_LIST_FILE}.`,
    ...copyNote(report),
    ...protectedNote(root, report),
    ...(files.length > 0 ? ["Files that would gain the most:", ...files] : []),
    `When the person mentions HumanReadable, ${DIAGNOSIS_FOLDER}/${DIAGNOSIS_FILE} says how to answer: first a diagnosis without changing any file, then the corrections the person chooses. Otherwise this is only background information.`,
  ].join("\n");
}

export function buildDiagnosis(root: string, report: ProjectReport, updatedAt: Date): Diagnosis {
  const ordered = toImproveFirst(report.files);
  const rows = ordered.flatMap((file) => file.issues.map((issue) => issueRow(root, file, issue)));
  const listed = rows.slice(0, MAX_LISTED_ISSUES);
  const limit = rows.length > listed.length ? ` The list holds the first ${listed.length}, from the files to improve first.` : "";
  const summary = [
    `# Readability of ${path.basename(root)}: ${report.score}/100`,
    `Updated ${updatedAt.toISOString()}. ${report.files.length} files, ${report.issueTotal} issues, ${report.skipped.length} generated or very large files left out.${limit}`,
    GUIDE,
    REVIEW_GUIDE,
    CORRECTION_GUIDE,
    ...copyNote(report),
    ...protectedNote(root, report),
    stepSection(root, report),
    causeSection(report),
    ruleSection(report.files),
    folderSection(root, report.files),
    "## Files to improve first (hard to read, long, and often changed)",
    ...ordered.slice(0, DETAILED_FILES).map((file) => fileSection(root, file)),
  ].join("\n\n");
  return { summary: `${summary}\n`, issueList: `${["file\tline\trule\tfix\tproblem", ...listed].join("\n")}\n`, brief: buildBrief(root, report, ordered) };
}
