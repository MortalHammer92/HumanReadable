// What the side panel shows, computed from the analysis results. No VS Code here, so it can be tested on its own.
import * as path from "node:path";
import {
  analyzeSource,
  acceptedFrom,
  canBeRemoved,
  cleanupKey,
  applyEdits,
  commonCauses,
  filePriority,
  fileScore,
  firstStatement,
  fixSource,
  nextSteps,
  pathKey,
  projectScore,
  type AnalyzeOptions,
  type CleanupItem,
  type Confidence,
  type FileReport,
  type Fix,
  type Issue,
  type LanguageSpec,
  type ProjectReport,
} from "@humanreadable/core";

// Longer lists would be slow to draw and nobody would read them to the end.
const MAX_SHOWN_ISSUES = 150;
const MAX_SHOWN_CLEANUP = 100;
// What fits in a short sitting: a goal, not a list of everything.
export const GOAL_STEPS = 10;
const SHOWN_CAUSES = 8;
// A preview shows the start of a change; the editor shows the rest.
const MAX_PREVIEW_LINES = 6;

/** Name of each rule for a person, and what to do when no automatic fix exists. */
const RULES: Record<string, { title: string; advice: string }> = {
  HR001: { title: "Long functions", advice: "Split it into smaller functions." },
  HR002: { title: "Deep nesting", advice: "Return early, or move the inner part into a function." },
  HR003: { title: "Vague names", advice: "Name it after what it holds or does." },
  HR004: { title: "Magic numbers", advice: "Put it in a constant with a clear name." },
  HR005: { title: "Comments that repeat the code", advice: "Delete it, or say why instead of what." },
  HR006: { title: "Unused names", advice: "Remove it." },
  HR007: { title: "Long files", advice: "Move what belongs together into a new file." },
  HR008: { title: "Complicated conditions", advice: "Give the condition a name in a variable." },
  HR009: { title: "Too many parameters", advice: "Group the ones that go together." },
  HR010: { title: "Code left in comments", advice: "Delete it: git still has it." },
  HR011: { title: "Errors ignored in silence", advice: "Handle it, or say why it can be ignored." },
  HR012: { title: "Tests that check nothing", advice: "Compare the result with what is expected." },
  HR013: { title: "Comments about past changes", advice: "Explain the code as it is now." },
  HR014: { title: "Unfinished code", advice: "Write the real code, or make it fail clearly." },
  HR101: { title: "Naming style", advice: "Rename it like the rest of the code." },
  HR102: { title: "Names in two languages", advice: "Keep a single human language in the names." },
  HR103: { title: "Duplicate code", advice: "Keep one version and call it everywhere." },
  HR104: { title: "Repeated HTML", advice: "Move it into a partial." },
};

const CLEANUP_GROUPS: Record<Confidence, { label: string; explanation: string }> = {
  safe: { label: "Safe to remove", explanation: "Nothing uses them." },
  probable: { label: "Probably unused", explanation: "Look at each one before you check it." },
  check: { label: "To check", explanation: "HumanReadable cannot be sure. Nothing here is ever removed for you." },
};

export interface PanelIssue {
  /** Place of the issue in the list the extension keeps. */
  position: number;
  title: string;
  line: number;
  summary: string;
  message: string;
  code: string;
  advice: string;
  fixTitle?: string;
  before?: string[];
  after?: string[];
}

export interface FileView {
  name: string;
  version: number;
  score: number;
  scoreAfterFix: number;
  safeFixCount: number;
  leftAfterFix: number;
  issueTotal: number;
  issues: PanelIssue[];
}

/** Something that would make the results of this project more useful, with one click. */
export type ProjectTip =
  | { kind: "copies"; folder: string; fileCount: number; copiedPercent: number }
  | { kind: "languages"; count: number };

/** One of the corrections to make first. */
export interface PanelStep {
  path: string;
  line: number;
  title: string;
  summary: string;
}

/** A name or a number behind many issues, and what to add to the settings to accept it. */
export interface PanelCause {
  subject: string;
  title: string;
  count: number;
  fileCount: number;
  path: string;
  line: number;
  accept?: string | number;
}

export interface ProjectView {
  name: string;
  score: number;
  issueTotal: number;
  quickFixes: number;
  skippedCount: number;
  titles: Record<string, string>;
  tips: ProjectTip[];
  steps: PanelStep[];
  causes: PanelCause[];
  files: { path: string; score: number; lines: number; issues: number; changes: number; priority: number; rules: Record<string, number> }[];
}

export interface CleanupView {
  total: number;
  safeCount: number;
  /** The safe items, shown or not, to check them all at once. */
  safeKeys: string[];
  groups: { label: string; explanation: string; total: number; entries: { key: string; canBeRemoved: boolean; name: string; kind: string; path: string; line?: number; reason: string }[] }[];
}

function withoutCommonIndent(lines: readonly string[]): string[] {
  const indents = lines.filter((line) => line.trim() !== "").map((line) => line.length - line.trimStart().length);
  const shared = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((line) => line.slice(shared));
}

function shortened(lines: readonly string[]): string[] {
  const shown = withoutCommonIndent(lines.slice(0, MAX_PREVIEW_LINES));
  return lines.length > MAX_PREVIEW_LINES ? [...shown, "…"] : shown;
}

/** The lines a fix replaces and the lines it writes, without the unchanged lines around them. */
export function fixPreview(source: string, fix: Fix): { before: string[]; after: string[] } {
  const before = source.split(/\r?\n/);
  const after = applyEdits(source, fix.edits).split(/\r?\n/);
  let start = 0;
  while (start < before.length && before[start] === after[start]) {
    start += 1;
  }
  let same = 0;
  while (same < Math.min(before.length, after.length) - start && before[before.length - 1 - same] === after[after.length - 1 - same]) {
    same += 1;
  }
  return { before: shortened(before.slice(start, before.length - same)), after: shortened(after.slice(start, after.length - same)) };
}

function panelIssue(source: string, lines: readonly string[], issue: Issue, position: number): PanelIssue {
  const rule = RULES[issue.ruleId];
  return {
    position,
    title: rule?.title ?? issue.ruleName,
    line: issue.start.row + 1,
    summary: firstStatement(issue.message),
    message: issue.message,
    code: (lines[issue.start.row] ?? "").trim(),
    advice: rule?.advice ?? "Rewrite it so that a person can read it easily.",
    ...(issue.fix ? { fixTitle: issue.fix.title, ...fixPreview(source, issue.fix) } : {}),
  };
}

/** The open file: its issues, and the score it would get after the safe fixes. */
export async function fileView(
  file: { name: string; version: number; source: string; language: LanguageSpec },
  issues: readonly Issue[],
  options: AnalyzeOptions,
): Promise<FileView> {
  const fixed = await fixSource(file.source, file.language, options);
  const left = fixed.applied.length > 0 ? await analyzeSource(fixed.source, file.language, options) : issues;
  const lines = file.source.split(/\r?\n/);
  return {
    name: file.name,
    version: file.version,
    score: fileScore(issues, lines.length),
    scoreAfterFix: fileScore(left, fixed.source.split("\n").length),
    safeFixCount: fixed.applied.length,
    leftAfterFix: left.length,
    issueTotal: issues.length,
    issues: issues.slice(0, MAX_SHOWN_ISSUES).map((issue, position) => panelIssue(file.source, lines, issue, position)),
  };
}

function relativePath(root: string, fileName: string): string {
  return path.relative(root, fileName).split(path.sep).join("/");
}

function countByRule(issues: readonly Issue[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const issue of issues) {
    counts[issue.ruleId] = (counts[issue.ruleId] ?? 0) + 1;
  }
  return counts;
}

export function hasSafeFix(issue: Issue): boolean {
  return issue.fix?.safety === "safe";
}

export const LANGUAGE_RULE_ID = "HR102";
// Fewer names than this in another language look like slips, not like a choice.
const MIN_NAMES_FOR_TIP = 30;

function tipsFor(report: ProjectReport, issues: readonly Issue[]): ProjectTip[] {
  const copies = (report.copyFolders ?? []).map((found): ProjectTip => ({ kind: "copies", ...found }));
  const count = issues.filter((issue) => issue.ruleId === LANGUAGE_RULE_ID).length;
  return count >= MIN_NAMES_FOR_TIP ? [...copies, { kind: "languages", count }] : copies;
}

// These rules compare files with each other: the open file alone does not say whether they are settled.
const PROJECT_RULES = new Set(["HR103", "HR104"]);

/** The report with the issues of a file as it is being written, or undefined when nothing changed. */
export function withLiveFile(report: ProjectReport, fileName: string, issues: readonly Issue[], lineTotal: number): ProjectReport | undefined {
  const key = pathKey(fileName);
  const position = report.files.findIndex((file) => pathKey(file.fileName) === key);
  const file = report.files[position];
  if (!file) {
    return undefined;
  }
  const current = [...issues, ...file.issues.filter((issue) => PROJECT_RULES.has(issue.ruleId))];
  const describe = (found: readonly Issue[]): string => found.map((issue) => `${issue.start.row} ${issue.message}`).sort().join("\n");
  if (describe(current) === describe(file.issues)) {
    return undefined;
  }
  const files = [...report.files];
  files[position] = { ...file, issues: current, lineTotal, score: fileScore(current, lineTotal) };
  return { ...report, files, score: projectScore(files), issueTotal: report.issueTotal - file.issues.length + current.length };
}

/** The project, or only some of its files: the scores of each file and the counts by rule. */
export function projectView(root: string, report: ProjectReport, files: readonly FileReport[]): ProjectView {
  const issues = files.flatMap((file) => file.issues);
  return {
    name: path.basename(root),
    score: projectScore(files),
    issueTotal: issues.length,
    quickFixes: issues.filter(hasSafeFix).length,
    skippedCount: report.skipped.length,
    titles: Object.fromEntries(Object.entries(RULES).map(([ruleId, rule]) => [ruleId, rule.title])),
    tips: tipsFor(report, issues),
    steps: nextSteps(files, GOAL_STEPS).map(({ file, issue }) => ({
      path: relativePath(root, file.fileName),
      line: issue.start.row + 1,
      title: RULES[issue.ruleId]?.title ?? issue.ruleName,
      summary: firstStatement(issue.message),
    })),
    causes: commonCauses(files, SHOWN_CAUSES).map(({ ruleId, subject, count, fileCount, example }) => ({
      subject,
      title: RULES[ruleId]?.title ?? ruleId,
      count,
      fileCount,
      path: relativePath(root, example.fileName),
      line: example.line,
      accept: acceptedFrom({ ruleId, subject }),
    })),
    files: files.map((file) => ({
      path: relativePath(root, file.fileName),
      score: file.score,
      lines: file.lineTotal,
      issues: file.issues.length,
      changes: file.changeCount ?? 0,
      priority: filePriority(file),
      rules: countByRule(file.issues),
    })),
  };
}

export function cleanupView(root: string, plan: readonly CleanupItem[]): CleanupView {
  const groups = (["safe", "probable", "check"] as const).map((confidence) => {
    const found = plan.filter((unused) => unused.confidence === confidence);
    return {
      ...CLEANUP_GROUPS[confidence],
      total: found.length,
      entries: found.slice(0, MAX_SHOWN_CLEANUP).map((unused) => ({
        key: cleanupKey(root, unused),
        canBeRemoved: canBeRemoved(unused),
        name: unused.name ?? path.basename(unused.fileName),
        kind: unused.kind,
        path: relativePath(root, unused.fileName),
        line: unused.line,
        reason: unused.reason,
      })),
    };
  });
  const safeKeys = plan.filter((unused) => unused.confidence === "safe" && canBeRemoved(unused)).map((unused) => cleanupKey(root, unused));
  return { total: plan.length, safeCount: groups[0]?.total ?? 0, safeKeys, groups: groups.filter((group) => group.total > 0) };
}
