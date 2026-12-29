// The analysis, cleanup and fix tasks that read the whole project, with the saved analysis cache.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import {
  AnalysisCache,
  analyzeProject,
  applySafeFixesInCommit,
  buildDiagnosis,
  buildGuide,
  findConfig,
  gitIgnoredFiles,
  isIgnored,
  languageFromFileName,
  planCleanup,
  readOtherFiles,
  recentChanges,
  reviewChanges,
  reviewMarkdown,
  saveDiagnosis,
  testRunner,
  withChangeCounts,
  type CleanupItem,
  type Issue,
  type ProjectReport,
  type SourceFile,
} from "@humanreadable/core";
import type { WorkerReply, WorkerRequest } from "./projectAnalyzer";

async function loadCache(cacheFile: string): Promise<AnalysisCache> {
  try {
    return AnalysisCache.fromJSON(JSON.parse(await fs.readFile(cacheFile, "utf8")));
  } catch {
    // No cache yet, or an unreadable one: start from scratch.
    return new AnalysisCache();
  }
}

async function saveCache(cache: AnalysisCache, cacheFile: string): Promise<void> {
  if (!cache.hasChanges) {
    return;
  }
  await fs.mkdir(path.dirname(cacheFile), { recursive: true });
  await fs.writeFile(cacheFile, JSON.stringify(cache));
  cache.markSaved();
}

export type ReportProgress = (done: number, total: number) => void;

// Often enough for a lively counter, rarely enough to cost nothing.
const PROGRESS_STEP = 50;

/** Reads the source files one at a time, so that a large project never has to fit in memory. */
async function* readSourceFiles(fileNames: readonly string[], reportProgress?: ReportProgress): AsyncGenerator<SourceFile> {
  for (const [position, fileName] of fileNames.entries()) {
    if (position % PROGRESS_STEP === 0) {
      reportProgress?.(position, fileNames.length);
    }
    const language = languageFromFileName(fileName);
    // A file deleted since it was listed is simply left out.
    const source = language ? await fs.readFile(fileName, "utf8").catch(() => undefined) : undefined;
    if (language && source !== undefined) {
      yield { fileName, source, language };
    }
  }
}

/** The files written for the project: what .gitignore leaves out is installed or generated. */
async function ownFiles(root: string, fileNames: readonly string[]): Promise<string[]> {
  const ignored = await gitIgnoredFiles(root, fileNames);
  return fileNames.filter((fileName) => !ignored.has(fileName));
}

/** The report without the text of the fixes, which the project view does not use: much lighter to send. */
function withoutFixText(report: ProjectReport): ProjectReport {
  const lighter = (issue: Issue): Issue => ({ ...issue, fix: issue.fix && { ...issue.fix, edits: [] } });
  return { ...report, files: report.files.map((file) => ({ ...file, issues: file.issues.map(lighter) })) };
}

/** Does the work of each request: normally inside the worker thread, or in place while debugging. */
export class ProjectTasks {
  private readonly cacheLoading: Promise<AnalysisCache>;

  constructor(private readonly cacheFile: string) {
    this.cacheLoading = loadCache(cacheFile);
  }

  async answer(request: WorkerRequest, reportProgress?: ReportProgress): Promise<WorkerReply> {
    if (request.task === "project") {
      const cache = await this.cacheLoading;
      const files = readSourceFiles(await ownFiles(request.root, request.fileNames), reportProgress);
      const report = withChangeCounts(await analyzeProject(files, request.options, cache, request.root), await recentChanges(request.root));
      // The cache only saves time: failing to write it must not hide the report.
      await saveCache(cache, this.cacheFile).catch((error: unknown) => console.error("HumanReadable could not save its cache", error));
      if (request.saveDiagnosis) {
        await saveDiagnosis(request.root, buildDiagnosis(request.root, report, new Date()));
      }
      return { id: request.id, report: withoutFixText(report) };
    }
    if (request.task === "fix") {
      const files = readSourceFiles(await ownFiles(request.root, request.fileNames));
      return { id: request.id, fixes: await applySafeFixesInCommit(request.root, files, request.options, request.testCommand ? testRunner(request.root, request.testCommand) : undefined) };
    }
    if (request.task === "review") {
      const files: SourceFile[] = [];
      for await (const file of readSourceFiles(await ownFiles(request.root, request.fileNames))) {
        files.push(file);
      }
      const { root, options, testCommand } = request;
      return { id: request.id, review: reviewMarkdown(root, await reviewChanges({ root, files, options, testCommand })) };
    }
    if (request.task === "guide") {
      const files = readSourceFiles(await ownFiles(request.root, request.fileNames), reportProgress);
      return { id: request.id, guide: await buildGuide(request.root, files) };
    }
    return { id: request.id, plan: await this.planCleanup(request.root, request.fileNames) };
  }

  /** The cleanup compares every file with every other, ignored files included: they may use the project's code. */
  private async planCleanup(root: string, fileNames: readonly string[]): Promise<CleanupItem[]> {
    const config = await findConfig(root);
    const isSkipped = (fileName: string): boolean => Boolean(config && isIgnored(fileName, config.directory, config.config.ignore ?? []));
    const sourceFiles: SourceFile[] = [];
    for await (const file of readSourceFiles(fileNames)) {
      sourceFiles.push(file);
    }
    const isLocked = (fileName: string): boolean => Boolean(config && isIgnored(fileName, config.directory, config.config.protected ?? []));
    return planCleanup({ root, sourceFiles, otherFiles: await readOtherFiles(root, isSkipped), isProtected: isLocked });
  }
}
