import { analyzeSource, type AnalyzeOptions } from "./analyze";
import { AnalysisCache, type FileAnalysis } from "./cache";
import { DUPLICATE_CODE_RULE_ID, duplicateIssues, functionFingerprints, type SourceFile } from "./duplicates";
import { skipReason } from "./handwritten";
import { isTestFile } from "./languages";
import { DUPLICATE_MARKUP_RULE_ID, duplicateMarkupIssues } from "./partials";
import { fileScore, projectScore } from "./score";
import type { Issue } from "./types";

export interface FileReport {
  fileName: string;
  issues: Issue[];
  lineTotal: number;
  score: number;
}

/** A file left out of the analysis because it is not written by hand. */
export interface SkippedFile {
  fileName: string;
  reason: string;
}

export interface ProjectReport {
  files: FileReport[];
  score: number;
  issueTotal: number;
  skipped: SkippedFile[];
}

function byPosition(first: Issue, second: Issue): number {
  return first.start.row - second.start.row || first.start.column - second.start.column;
}

function isDisabled(options: AnalyzeOptions, ruleId: string, ruleName: string): boolean {
  const disabled = options.disabledRules ?? [];
  return disabled.includes(ruleId) || disabled.includes(ruleName);
}

/** The per-file part of the analysis. Test files are left out of the copy search: repeated setup code is normal in tests. */
async function analyzeFile(file: SourceFile, options: AnalyzeOptions): Promise<FileAnalysis> {
  const searchCopies = !isDisabled(options, DUPLICATE_CODE_RULE_ID, "duplicate-code") && !isTestFile(file.fileName);
  return {
    issues: await analyzeSource(file.source, file.language, { ...options, fileName: file.fileName }),
    fingerprints: searchCopies ? await functionFingerprints(file) : [],
    lineTotal: file.source.split("\n").length,
  };
}

/**
 * Analyzes several files together: every per-file rule, plus HR103 and HR104, which compare
 * functions and view markup across files. Generated, minified and very large files are left out.
 * With a cache, only the files that changed since the last call are analyzed again.
 */
export async function analyzeProject(
  files: readonly SourceFile[],
  options: AnalyzeOptions = {},
  cache?: AnalysisCache,
): Promise<ProjectReport> {
  const analyzed: { file: SourceFile; analysis: FileAnalysis }[] = [];
  const skipped: SkippedFile[] = [];
  for (const file of files) {
    const reason = skipReason(file.fileName, file.source);
    if (reason) {
      skipped.push({ fileName: file.fileName, reason });
      continue;
    }
    const key = AnalysisCache.keyFor(file.source, options);
    let analysis = cache?.find(file.fileName, key);
    if (!analysis) {
      analysis = await analyzeFile(file, options);
      cache?.store(file.fileName, key, analysis);
    }
    analyzed.push({ file, analysis });
  }
  cache?.keepOnly(analyzed.map(({ file }) => file.fileName));
  return buildReport(analyzed, options, skipped);
}

function buildReport(
  analyzed: readonly { file: SourceFile; analysis: FileAnalysis }[],
  options: AnalyzeOptions,
  skipped: SkippedFile[],
): ProjectReport {
  const copies = duplicateIssues(analyzed.map(({ analysis }) => analysis.fingerprints));
  const markupCopies = isDisabled(options, DUPLICATE_MARKUP_RULE_ID, "duplicate-markup")
    ? new Map<string, Issue[]>()
    : duplicateMarkupIssues(analyzed.map(({ file }) => file).filter((file) => file.language.template === "erb"));
  const reports = analyzed.map(({ file, analysis }): FileReport => {
    const issues = [...analysis.issues, ...(copies.get(file.fileName) ?? []), ...(markupCopies.get(file.fileName) ?? [])].sort(byPosition);
    return { fileName: file.fileName, issues, lineTotal: analysis.lineTotal, score: fileScore(issues, analysis.lineTotal) };
  });
  return {
    files: reports,
    score: projectScore(reports),
    issueTotal: reports.reduce((sum, report) => sum + report.issues.length, 0),
    skipped,
  };
}
