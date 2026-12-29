import { promises as fs } from "node:fs";
import * as path from "node:path";
import {
  agentReport,
  unifiedDiff,
  fixSource,
  toAgentTasks,
  buildStyleProfile,
  commonCauses,
  firstStatement,
  nextSteps,
  CONFIG_FILE_NAME,
  countNameHabits,
  emptyHabits,
  readConfig,
  type AnalyzeOptions,
  type Issue,
  type LanguageId,
  type NameHabits,
  type ProjectConfig,
  type ProjectReport,
} from "@humanreadable/core";
import { parseArguments, UsageError } from "./options";
import { comparisonMarkdown, describeComparison, reportFor } from "./compare";
import { loadProject } from "./project";
import { toSarif } from "./sarif";

export const VERSION = "1.2.0";

// How many of the worst files the text report lists.
const REPORT_FILE_LIMIT = 15;
const LISTED_CAUSES = 8;
const LISTED_STEPS = 10;
// Column widths of the text report, so that numbers line up.
const COUNT_COLUMN_WIDTH = 5;
const SCORE_COLUMN_WIDTH = 3;
const ISSUES_COLUMN_WIDTH = 10;

export function plural(count: number, word: string): string {
  const pluralWord = word.endsWith("x") ? `${word}es` : `${word}s`;
  return `${count} ${count === 1 ? word : pluralWord}`;
}

export function displayPath(fileName: string): string {
  return path.relative(process.cwd(), fileName) || fileName;
}

function formatIssue(fileName: string, issue: Issue): string {
  // Editors and terminals expect one-based lines and columns.
  const location = `${displayPath(fileName)}:${issue.start.row + 1}:${issue.start.column + 1}`;
  return `${location}  ${issue.ruleId} ${issue.ruleName}  ${issue.message}`;
}

function singlePath(paths: string[], command: string): string {
  if (paths.length > 1) {
    throw new UsageError(`${command} takes one file or folder, e.g. \`humanreadable ${command} .\``);
  }
  return paths[0] ?? ".";
}

/** `scan`: prints every issue, one per line. Exit code 1 when there is at least one. */
export async function runScan(args: string[]): Promise<number> {
  const parsed = parseArguments(args, ["--new"]);
  const { format } = parsed;
  const report = await reportFor(singlePath(parsed.paths, "scan"), parsed);
  if (format === "json") {
    console.log(JSON.stringify(report, null, 2));
  } else if (format === "sarif") {
    console.log(JSON.stringify(toSarif(report, process.cwd(), VERSION), null, 2));
  } else if (format === "agent") {
    const tasks = report.files.flatMap((file) => toAgentTasks(displayPath(file.fileName), file.issues));
    console.log(JSON.stringify(agentReport(tasks), null, 2));
  } else {
    report.files.forEach((file) => file.issues.forEach((issue) => console.log(formatIssue(file.fileName, issue))));
    const summary = `Checked ${plural(report.files.length, "file")}, found ${plural(report.issueTotal, "issue")}.`;
    console.log(`\n${summary} Readability score: ${report.score}/100.`);
  }
  return report.issueTotal > 0 ? 1 : 0;
}

/** One decision settles many issues: these come first. */
function printCauses(report: ProjectReport): void {
  const causes = commonCauses(report.files, LISTED_CAUSES);
  if (causes.length > 0) {
    console.log(`\nWhat comes back the most (accept it in ${CONFIG_FILE_NAME}, or rename it):`);
    causes.forEach(({ ruleId, subject, count, fileCount }) => {
      console.log(`  ${String(count).padStart(COUNT_COLUMN_WIDTH)}  ${ruleId} ${subject}  (${plural(fileCount, "file")})`);
    });
  }
}

function printNextSteps(report: ProjectReport): void {
  const steps = nextSteps(report.files, LISTED_STEPS);
  if (steps.length > 0) {
    console.log(`\nThe ${plural(steps.length, "correction")} that would help the most:`);
    steps.forEach(({ file, issue }, position) => {
      console.log(`  ${position + 1}. ${displayPath(file.fileName)}:${issue.start.row + 1}  ${issue.ruleId}  ${firstStatement(issue.message)}`);
    });
  }
}

/** `report`: a summary of the project, its score and the files that need attention first. */
export async function runReport(args: string[]): Promise<number> {
  const parsed = parseArguments(args, ["--new"]);
  const { format, since } = parsed;
  const target = singlePath(parsed.paths, "report");
  if (since) {
    const { root, comparison } = await describeComparison(target, parsed.analyzeOptions, since);
    console.log(format === "json" ? JSON.stringify(comparison, null, 2) : comparisonMarkdown(root, comparison, since));
    return 0;
  }
  const report = await reportFor(target, parsed);
  if (format === "json") {
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }
  const countsByRule = new Map<string, number>();
  report.files.flatMap((file) => file.issues).forEach((issue) => {
    const rule = `${issue.ruleId} ${issue.ruleName}`;
    countsByRule.set(rule, (countsByRule.get(rule) ?? 0) + 1);
  });
  console.log(`Readability score: ${report.score}/100 (${plural(report.files.length, "file")}, ${plural(report.issueTotal, "issue")})\n`);
  console.log("Issues by rule:");
  [...countsByRule].sort(([first], [second]) => first.localeCompare(second)).forEach(([rule, count]) => {
    console.log(`  ${String(count).padStart(COUNT_COLUMN_WIDTH)}  ${rule}`);
  });
  printCauses(report);
  printNextSteps(report);
  const worst = report.files.filter((file) => file.issues.length > 0).sort((first, second) => first.score - second.score);
  console.log(`\nFiles to look at first:`);
  worst.slice(0, REPORT_FILE_LIMIT).forEach((file) => {
    console.log(`  ${String(file.score).padStart(SCORE_COLUMN_WIDTH)}/100  ${plural(file.issues.length, "issue").padEnd(ISSUES_COLUMN_WIDTH)}  ${displayPath(file.fileName)}`);
  });
  if (worst.length === 0) {
    console.log("  none: every file is clean.");
  }
  return 0;
}

function describeProfile(habitsByLanguage: Map<LanguageId, NameHabits>, config: ProjectConfig): string[] {
  const lines = Object.entries(config.style?.naming ?? {}).map(([language, style]) => {
    const habits = habitsByLanguage.get(language as LanguageId) ?? emptyHabits();
    return `  ${language}: ${style} (${habits.snakeCase} snake_case names, ${habits.camelCase} camelCase names)`;
  });
  if (config.style?.naturalLanguage) {
    lines.push(`  names are written in ${config.style.naturalLanguage}`);
  }
  return lines;
}

/** `init`: learns the project's habits and writes them to .humanreadable.json, keeping other settings. */
export async function runInit(args: string[]): Promise<number> {
  const { paths } = parseArguments(args);
  const target = singlePath(paths, "init");
  const project = await loadProject(target, {});
  const habitsByLanguage = new Map<LanguageId, NameHabits>();
  for (const file of project.files) {
    const habits = await countNameHabits(file.source, file.language);
    const total = habitsByLanguage.get(file.language.id) ?? emptyHabits();
    for (const key of Object.keys(total) as (keyof NameHabits)[]) {
      total[key] += habits[key];
    }
    habitsByLanguage.set(file.language.id, total);
  }
  const configPath = path.join(target, CONFIG_FILE_NAME);
  const existing = await fs.stat(configPath).then(() => readConfig(configPath), () => ({}) as ProjectConfig);
  const config: ProjectConfig = { ...existing, style: buildStyleProfile(habitsByLanguage) };
  await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  console.log(`Wrote ${displayPath(configPath)} from ${plural(project.files.length, "file")}:`);
  describeProfile(habitsByLanguage, config).forEach((line) => console.log(line));
  return 0;
}

export interface FileChange {
  fileName: string;
  applied: string[];
  before: string;
  after: string;
}

/** Applies every safe fix of a project. With `dryRun`, nothing is written: the changes are only listed. */
export async function applySafeFixes(target: string, options: AnalyzeOptions, dryRun: boolean): Promise<FileChange[]> {
  const project = await loadProject(target, options);
  const changes: FileChange[] = [];
  for (const file of project.files) {
    const fixed = await fixSource(file.source, file.language, { ...project.options, fileName: file.fileName });
    if (fixed.applied.length === 0) {
      continue;
    }
    if (!dryRun) {
      await fs.writeFile(file.fileName, fixed.source, "utf8");
    }
    changes.push({ fileName: file.fileName, applied: fixed.applied, before: file.source, after: fixed.source });
  }
  return changes;
}

/** `fix`: applies every safe fix and writes the files back. `--dry-run` only lists what would change. */
export async function runFix(args: string[]): Promise<number> {
  const { paths, analyzeOptions, switches } = parseArguments(args, ["--safe", "--dry-run", "--diff"]);
  const dryRun = switches.has("--dry-run");
  const changes = await applySafeFixes(singlePath(paths, "fix"), analyzeOptions, dryRun);
  for (const change of changes) {
    console.log(displayPath(change.fileName));
    change.applied.forEach((applied) => console.log(`  ${applied}`));
    if (switches.has("--diff")) {
      console.log(unifiedDiff(displayPath(change.fileName), change.before, change.after));
    }
  }
  const fixTotal = changes.reduce((sum, change) => sum + change.applied.length, 0);
  const verb = dryRun ? "Would apply" : "Applied";
  console.log(`\n${verb} ${plural(fixTotal, "safe fix")} in ${plural(changes.length, "file")}.`);
  if (fixTotal > 0 && !dryRun) {
    console.log("Review the changes with `git diff` before committing them.");
  }
  return 0;
}
