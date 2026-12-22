// The analysis, cleanup and fix tasks that read the whole project, with the saved analysis cache.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import {
  AnalysisCache,
  analyzeProject,
  applySafeFixesInCommit,
  findConfig,
  isIgnored,
  languageFromFileName,
  planCleanup,
  readOtherFiles,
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

async function readSourceFiles(fileNames: readonly string[]): Promise<SourceFile[]> {
  const files: SourceFile[] = [];
  for (const fileName of fileNames) {
    const language = languageFromFileName(fileName);
    if (language) {
      // A file deleted since it was listed is simply left out.
      const source = await fs.readFile(fileName, "utf8").catch(() => undefined);
      if (source !== undefined) {
        files.push({ fileName, source, language });
      }
    }
  }
  return files;
}

/** Does the work of each request: normally inside the worker thread, or in place while debugging. */
export class ProjectTasks {
  private readonly cacheLoading: Promise<AnalysisCache>;

  constructor(private readonly cacheFile: string) {
    this.cacheLoading = loadCache(cacheFile);
  }

  async answer(request: WorkerRequest): Promise<WorkerReply> {
    const files = await readSourceFiles(request.fileNames);
    if (request.task === "project") {
      const cache = await this.cacheLoading;
      const report = await analyzeProject(files, request.options, cache);
      await saveCache(cache, this.cacheFile);
      return { id: request.id, report };
    }
    if (request.task === "fix") {
      return { id: request.id, fixes: await applySafeFixesInCommit(request.root, files, request.options) };
    }
    const config = await findConfig(request.root);
    const isSkipped = (fileName: string): boolean => Boolean(config && isIgnored(fileName, config.directory, config.config.ignore ?? []));
    const otherFiles = await readOtherFiles(request.root, isSkipped);
    return { id: request.id, plan: await planCleanup({ root: request.root, sourceFiles: files, otherFiles }) };
  }
}
