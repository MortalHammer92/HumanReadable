// Compares the project with an earlier revision in git: what did this branch, or this pull request, add?
import * as path from "node:path";
import { countIdentities, issueIdentity, issuesBeyond } from "./addedIssues";
import { analyzeSource, type AnalyzeOptions } from "./analyze";
import { pathKey } from "./files";
import { changedSince, textAtRevision } from "./git";
import { languageFromFileName } from "./languages";
import type { FileReport, ProjectReport } from "./project";
import { fileScore, projectScore } from "./score";
import type { Issue } from "./types";

export interface RevisionComparison {
  /** The changed files, with only the issues that were added. */
  files: FileReport[];
  addedTotal: number;
  /** Issues of the changed files that are gone. */
  removedTotal: number;
  /** Score of the changed files before and after. Undefined before when all of them are new. */
  scoreBefore?: number;
  scoreAfter: number;
}

// These rules compare files with each other: an earlier version of one file is not enough to find their issues again.
const PROJECT_RULES = new Set(["HR103", "HR104"]);

function isOwn(issue: Issue): boolean {
  return !PROJECT_RULES.has(issue.ruleId);
}

/** A copy is new when the function it is about was not in the file before. */
function wasThere(issue: Issue, before: string): boolean {
  const name = /"([^"]+)"/.exec(issue.message)?.[1];
  return !isOwn(issue) && (name === undefined || before.includes(name));
}

interface ComparedFile {
  after: FileReport;
  added: Issue[];
  before?: { issues: Issue[]; lineTotal: number };
}

async function compareFile(root: string, revision: string, file: FileReport, oldName: string | undefined, options: AnalyzeOptions): Promise<ComparedFile> {
  const language = languageFromFileName(file.fileName);
  const before = oldName === undefined ? undefined : textAtRevision(root, revision, oldName);
  if (!language || before === undefined) {
    return { after: file, added: file.issues };
  }
  const issues = await analyzeSource(before, language, { ...options, fileName: file.fileName });
  const added = issuesBeyond(countIdentities(issues), file.issues).filter((issue) => !wasThere(issue, before));
  return { after: file, added, before: { issues, lineTotal: before.split("\n").length } };
}

function scoreOf(issues: readonly Issue[], lineTotal: number): { score: number; lineTotal: number } {
  return { score: fileScore(issues.filter(isOwn), lineTotal), lineTotal };
}

/**
 * What changed between a revision (a branch, a tag, a commit) and the files as they are now. With a
 * branch, the comparison starts where the two separated, like a pull request does.
 */
export async function compareWithRevision(root: string, report: ProjectReport, options: AnalyzeOptions, revision: string): Promise<RevisionComparison> {
  const { base, oldNames } = await changedSince(root, revision);
  const compared: ComparedFile[] = [];
  for (const file of report.files) {
    const key = pathKey(path.resolve(file.fileName));
    if (oldNames.has(key)) {
      compared.push(await compareFile(root, base, file, oldNames.get(key), options));
    }
  }
  const earlier = compared.flatMap(({ before }) => (before ? [scoreOf(before.issues, before.lineTotal)] : []));
  const removed = compared.map(({ before, after }) => {
    const left = new Set(after.issues.map(issueIdentity));
    return (before?.issues ?? []).filter((issue) => !left.has(issueIdentity(issue))).length;
  });
  return {
    files: compared.map(({ after, added }) => ({ ...after, issues: added })),
    addedTotal: compared.reduce((sum, { added }) => sum + added.length, 0),
    removedTotal: removed.reduce((sum, count) => sum + count, 0),
    ...(earlier.length > 0 ? { scoreBefore: projectScore(earlier) } : {}),
    scoreAfter: projectScore(compared.map(({ after }) => scoreOf(after.issues, after.lineTotal))),
  };
}
