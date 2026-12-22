// Runs in a worker thread: reads and analyzes the project's files there, so that a project of
// thousands of files never freezes VS Code. Keeps an analysis cache, saved between sessions.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import {
  AnalysisCache,
  analyzeProject,
  applySafeFixesInCommit,
  findConfig,
  isIgnored,
  languageFromFileName,
  planCleanup,
  readOtherFiles,
  useBundledWasm,
  type SourceFile,
} from "@humanreadable/core";
import type { WorkerReply, WorkerRequest, WorkerSetup } from "./projectAnalyzer";

const setup = workerData as WorkerSetup;
if (setup.wasmFolder) {
  useBundledWasm(setup.wasmFolder);
}

async function loadCache(): Promise<AnalysisCache> {
  try {
    return AnalysisCache.fromJSON(JSON.parse(await fs.readFile(setup.cacheFile, "utf8")));
  } catch {
    // No cache yet, or an unreadable one: start from scratch.
    return new AnalysisCache();
  }
}

const cacheLoading = loadCache();

async function saveCache(cache: AnalysisCache): Promise<void> {
  if (!cache.hasChanges) {
    return;
  }
  await fs.mkdir(path.dirname(setup.cacheFile), { recursive: true });
  await fs.writeFile(setup.cacheFile, JSON.stringify(cache));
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

async function answer(request: WorkerRequest): Promise<WorkerReply> {
  const files = await readSourceFiles(request.fileNames);
  if (request.task === "project") {
    const cache = await cacheLoading;
    const report = await analyzeProject(files, request.options, cache);
    await saveCache(cache);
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

parentPort?.on("message", (request: WorkerRequest) => {
  answer(request).then(
    (reply) => parentPort?.postMessage(reply),
    (error: unknown) => parentPort?.postMessage({ id: request.id, error: error instanceof Error ? error.message : String(error) }),
  );
});
