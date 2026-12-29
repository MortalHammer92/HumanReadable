// The commands that only look at what was added: since a picture of the project, or since a git revision.
import * as path from "node:path";
import {
  analyzeProject,
  BASELINE_FILE,
  compareWithRevision,
  firstStatement,
  onlyNewIssues,
  readBaseline,
  saveBaseline,
  type AnalyzeOptions,
  type ProjectReport,
  type RevisionComparison,
} from "@humanreadable/core";
import { displayPath, plural } from "./commands";
import { parseArguments, UsageError, type ParsedArguments } from "./options";
import { loadProject } from "./project";

// A pull request comment is read in a minute; the details are in the code.
const LISTED_ISSUES = 25;

async function analyzeTarget(target: string, options: AnalyzeOptions): Promise<{ root: string; report: ProjectReport; options: AnalyzeOptions }> {
  const project = await loadProject(target, options);
  // Settings and pictures are at the root of the project, even when only a part of it is checked.
  const root = path.resolve(project.config?.directory ?? target);
  return { root, options: project.options, report: await analyzeProject(project.files, project.options, undefined, root) };
}

/** What a git revision did not have yet. */
export async function describeComparison(target: string, options: AnalyzeOptions, since: string): Promise<{ root: string; comparison: RevisionComparison }> {
  const analyzed = await analyzeTarget(target, options);
  return { root: analyzed.root, comparison: await compareWithRevision(path.resolve(target), analyzed.report, analyzed.options, since) };
}

/** The report of a project: all of it, or with `--since` and `--new`, only what was added. */
export async function reportFor(target: string, { analyzeOptions, since, switches }: ParsedArguments): Promise<ProjectReport> {
  const { root, report, options } = await analyzeTarget(target, analyzeOptions);
  if (since) {
    const { files, addedTotal, scoreAfter } = await compareWithRevision(path.resolve(target), report, options, since);
    return { ...report, files, issueTotal: addedTotal, score: scoreAfter };
  }
  if (!switches.has("--new")) {
    return report;
  }
  const baseline = await readBaseline(root);
  if (!baseline) {
    throw new UsageError(`--new needs a picture of the project to compare with: run \`humanreadable baseline\` first (it writes ${BASELINE_FILE}).`);
  }
  return onlyNewIssues(root, report, baseline);
}

/** `baseline`: takes a picture of the project, so that `--new` only shows what is added from now on. */
export async function runBaseline(args: string[]): Promise<number> {
  const { paths, analyzeOptions } = parseArguments(args);
  const { root, report } = await analyzeTarget(paths[0] ?? ".", analyzeOptions);
  await saveBaseline(root, report, new Date());
  console.log(`Wrote ${displayPath(path.join(root, BASELINE_FILE))}: ${plural(report.issueTotal, "issue")} known, score ${report.score}/100.`);
  console.log("Commit it, then use `humanreadable scan --new` to see only what was added since.");
  return 0;
}

function scoreLine({ scoreBefore, scoreAfter }: RevisionComparison): string {
  if (scoreBefore === undefined || scoreBefore === scoreAfter) {
    return `Score of the changed files: **${scoreAfter}/100**.`;
  }
  return `Score of the changed files: ${scoreBefore} → **${scoreAfter}/100**.`;
}

/** The comparison as a short Markdown text, for a pull request. */
export function comparisonMarkdown(root: string, comparison: RevisionComparison, since: string): string {
  const issues = comparison.files.flatMap((file) =>
    file.issues.map((issue) => {
      const place = `${path.relative(root, file.fileName).split(path.sep).join("/")}:${issue.start.row + 1}`;
      return { issue, line: `- \`${place}\` ${firstStatement(issue.message)}. (${issue.ruleId})` };
    }),
  );
  const ordered = [...issues.filter(({ issue }) => issue.severity === "warning"), ...issues.filter(({ issue }) => issue.severity !== "warning")];
  const left = ordered.length - LISTED_ISSUES;
  const removed = comparison.removedTotal > 0 ? ` It removes ${comparison.removedTotal}.` : "";
  const verdict = comparison.addedTotal === 0 ? "This change adds nothing hard to read." : `This change adds ${plural(comparison.addedTotal, "readability issue")}.`;
  return [
    "## HumanReadable",
    comparison.files.length === 0 ? `No code file changed since \`${since}\`.` : `${verdict}${removed}`,
    ...(comparison.files.length === 0 ? [] : [`${scoreLine(comparison)} ${plural(comparison.files.length, "file")} compared with \`${since}\`.`]),
    ...(ordered.length > 0 ? [ordered.slice(0, LISTED_ISSUES).map(({ line }) => line).join("\n")] : []),
    ...(left > 0 ? [`And ${left} more.`] : []),
  ].join("\n\n");
}
