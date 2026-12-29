import { promises as fs } from "node:fs";
import { cleanupChanges, type CleanupItem, type OtherFile } from "./cleanup";
import type { SourceFile } from "./duplicates";
import { findAllFiles } from "./files";
import { applyChecked, type RunTests } from "./checkedChange";
import { commitFiles, gitNotReady } from "./git";
import { languageFromFileName } from "./languages";
import { hasSyntaxError } from "./parser";

// Files read as text to find where code and data files are mentioned (settings, scripts, docs).
const TEXT_FILE = /\.(json|ya?ml|toml|cfg|ini|md|txt|html?|xml|sh|bat|ps1|cmd)$|(^|[\\/])(Dockerfile|Procfile|Makefile)$/i;
// Never read: such files may hold passwords or keys.
const SECRET_FILE = /(^|[\\/])\.env(\.|$)|\.(pem|key)$/i;
// Settings and documents are small: a larger text file is data, and reading thousands of them would fill the memory.
const MAX_TEXT_BYTES = 200_000;
export const CLEANUP_COMMIT_MESSAGE = "Remove unused code found by HumanReadable";

/** The files that are not code: data files, and the text of settings and scripts that may mention code. */
export async function readOtherFiles(target: string, isSkipped: (fileName: string) => boolean = () => false): Promise<OtherFile[]> {
  const others: OtherFile[] = [];
  for await (const fileName of findAllFiles(target)) {
    if (languageFromFileName(fileName) || SECRET_FILE.test(fileName) || isSkipped(fileName)) {
      continue;
    }
    const size = (await fs.stat(fileName)).size;
    const isSettings = TEXT_FILE.test(fileName) && size <= MAX_TEXT_BYTES;
    // A file deleted meanwhile mentions nothing.
    const readText = isSettings ? (): Promise<string> => fs.readFile(fileName, "utf8").catch(() => "") : undefined;
    others.push({ fileName, readText });
  }
  return others;
}

export interface AppliedCleanup {
  /** Set when nothing was changed, with the reason. */
  refused?: string;
  commit?: string;
  deletedFiles: string[];
  updatedFiles: string[];
}

/**
 * Removes the "safe" items of a cleanup plan and records everything in one git commit. Refuses
 * when the repository has uncommitted changes, or when a file would no longer parse, and undoes
 * everything when the tests of the project passed before and fail after.
 */
export async function applySafeCleanup(root: string, plan: readonly CleanupItem[], sourceFiles: readonly SourceFile[], runTests?: RunTests): Promise<AppliedCleanup> {
  const nothing = { deletedFiles: [], updatedFiles: [] };
  const notReady = gitNotReady(root);
  if (notReady) {
    return { ...nothing, refused: notReady };
  }
  const changes = cleanupChanges(plan, sourceFiles);
  if (changes.updatedFiles.size === 0 && changes.deletedFiles.length === 0) {
    return { ...nothing, refused: "no item is safe to remove" };
  }
  for (const [fileName, source] of changes.updatedFiles) {
    const language = languageFromFileName(fileName);
    if (language && (await hasSyntaxError(source, language))) {
      return { ...nothing, refused: `removing code from ${fileName} would break it` };
    }
  }
  const undone = await applyChecked({ contents: changes.updatedFiles, deleted: changes.deletedFiles }, runTests);
  if (undone) {
    return { ...nothing, refused: undone };
  }
  const updatedFiles = [...changes.updatedFiles.keys()];
  return { commit: commitFiles(root, [...updatedFiles, ...changes.deletedFiles], CLEANUP_COMMIT_MESSAGE), deletedFiles: changes.deletedFiles, updatedFiles };
}
