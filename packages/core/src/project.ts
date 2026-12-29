import * as path from "node:path";
import { analyzeSource, type AnalyzeOptions } from "./analyze";
import { AnalysisCache, type FileAnalysis } from "./cache";
import { isProtected } from "./config";
import { findCopyFolders, type CopyFolder } from "./copyFolders";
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
  /** How many recent commits changed this file, when it is known. */
  changeCount?: number;
  /** True in a folder that only holds copies of the rest of the project. */
  isCopy?: boolean;
  /** True when the project asks that nothing changes this file. */
  isProtected?: boolean;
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
  /** Folders that only hold copies of the rest: usually backups or archives to leave out. */
  copyFolders?: CopyFolder[];
}

interface AnalyzedFile {
  fileName: string;
  analysis: FileAnalysis;
  view?: SourceFile;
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
  const analysis: FileAnalysis = {
    issues: await analyzeSource(file.source, file.language, { ...options, fileName: file.fileName }),
    fingerprints: searchCopies ? await functionFingerprints(file) : [],
    lineTotal: file.source.split("\n").length,
  };
  // Names taken from the source keep the whole source in memory (V8 shares the text): a real copy frees it.
  return JSON.parse(JSON.stringify(analysis)) as FileAnalysis;
}

/**
 * Analyzes several files together: every per-file rule, plus HR103 and HR104, which compare
 * functions and view markup across files. Generated, minified and very large files are left out.
 * With a cache, only the files that changed since the last call are analyzed again. The files can
 * be read one at a time (async iterable), so a project never has to fit in memory as a whole. With the
 * root of the project, the report also names the folders that only hold copies.
 */
export async function analyzeProject(
  files: Iterable<SourceFile> | AsyncIterable<SourceFile>,
  options: AnalyzeOptions = {},
  cache?: AnalysisCache,
  root?: string,
): Promise<ProjectReport> {
  const analyzed: AnalyzedFile[] = [];
  const skipped: SkippedFile[] = [];
  for await (const file of files) {
    const reason = skipReason(file.fileName, file.source);
    if (reason) {
      skipped.push({ fileName: file.fileName, reason });
      continue;
    }
    const key = AnalysisCache.keyFor(file.fileName, file.source, options);
    let analysis = cache?.find(file.fileName, key);
    if (!analysis) {
      analysis = await analyzeFile(file, options);
      cache?.store(file.fileName, key, analysis);
    }
    // Only the views are needed again, to compare their markup: every other source is let go.
    analyzed.push({ fileName: file.fileName, analysis, view: file.language.template === "erb" ? file : undefined });
  }
  cache?.keepOnly(analyzed.map(({ fileName }) => fileName));
  const report = buildReport(analyzed, options, skipped);
  const relative = (fileName: string): string => path.relative(root ?? "", fileName).split(path.sep).join("/");
  const compared = analyzed.map(({ fileName, analysis }) => ({ relativePath: relative(fileName), fingerprints: analysis.fingerprints }));
  if (root === undefined) {
    return report;
  }
  const copyFolders = findCopyFolders(compared);
  const isCopy = (fileName: string): boolean => copyFolders.some(({ folder }) => relative(fileName).startsWith(`${folder}/`));
  return { ...report, copyFolders, files: report.files.map((file) => ({ ...file, isCopy: isCopy(file.fileName) })) };
}

function buildReport(
  analyzed: readonly AnalyzedFile[],
  options: AnalyzeOptions,
  skipped: SkippedFile[],
): ProjectReport {
  const copies = duplicateIssues(analyzed.map(({ analysis }) => analysis.fingerprints));
  const markupCopies = isDisabled(options, DUPLICATE_MARKUP_RULE_ID, "duplicate-markup")
    ? new Map<string, Issue[]>()
    : duplicateMarkupIssues(analyzed.flatMap(({ view }) => (view ? [view] : [])));
  const reports = analyzed.map(({ fileName, analysis }): FileReport => {
    const issues = [...analysis.issues, ...(copies.get(fileName) ?? []), ...(markupCopies.get(fileName) ?? [])].sort(byPosition);
    const locked = isProtected(fileName, options) ? { isProtected: true } : {};
    return { fileName, issues, lineTotal: analysis.lineTotal, score: fileScore(issues, analysis.lineTotal), ...locked };
  });
  return {
    files: reports,
    score: projectScore(reports),
    issueTotal: reports.reduce((sum, report) => sum + report.issues.length, 0),
    skipped,
  };
}
