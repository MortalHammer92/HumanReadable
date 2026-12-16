import { analyzeSource, type AnalyzeOptions } from "./analyze";
import { DUPLICATE_CODE_RULE_ID, findDuplicateFunctions, type SourceFile } from "./duplicates";
import { isTestFile } from "./languages";
import { fileScore, projectScore } from "./score";
import type { Issue } from "./types";

export interface FileReport {
  fileName: string;
  issues: Issue[];
  lineTotal: number;
  score: number;
}

export interface ProjectReport {
  files: FileReport[];
  score: number;
  issueTotal: number;
}

function byPosition(first: Issue, second: Issue): number {
  return first.start.row - second.start.row || first.start.column - second.start.column;
}

/**
 * Analyzes several files together: every per-file rule, plus HR103, which compares functions
 * across files. Test files are left out of the copy search: repeated setup code is normal in tests.
 */
export async function analyzeProject(files: readonly SourceFile[], options: AnalyzeOptions = {}): Promise<ProjectReport> {
  const disabled = new Set(options.disabledRules ?? []);
  const searchCopies = !disabled.has(DUPLICATE_CODE_RULE_ID) && !disabled.has("duplicate-code");
  const copies = searchCopies
    ? await findDuplicateFunctions(files.filter((file) => !isTestFile(file.fileName)))
    : new Map<string, Issue[]>();
  const reports: FileReport[] = [];
  for (const file of files) {
    const fileIssues = await analyzeSource(file.source, file.language, { ...options, fileName: file.fileName });
    const issues = [...fileIssues, ...(copies.get(file.fileName) ?? [])].sort(byPosition);
    const lineTotal = file.source.split("\n").length;
    reports.push({ fileName: file.fileName, issues, lineTotal, score: fileScore(issues, lineTotal) });
  }
  return {
    files: reports,
    score: projectScore(reports),
    issueTotal: reports.reduce((sum, report) => sum + report.issues.length, 0),
  };
}
