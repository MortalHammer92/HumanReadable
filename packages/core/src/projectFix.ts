import type { AnalyzeOptions } from "./analyze";
import type { SourceFile } from "./duplicates";
import { fixSource } from "./fixes/fixSource";
import { applyChecked, type RunTests } from "./checkedChange";
import { commitFiles, gitNotReady } from "./git";
import { skipReason } from "./handwritten";

export const FIX_COMMIT_MESSAGE = "Apply HumanReadable's safe fixes";

export interface AppliedProjectFixes {
  /** Set when nothing was changed, with the reason. */
  refused?: string;
  commit?: string;
  /** Each changed file, with the fixes applied to it. */
  fixedFiles: { fileName: string; applied: string[] }[];
}

/**
 * Applies every safe fix of every file and records them in one git commit, so that the whole
 * change can be undone with one `git revert`. Refuses when the repository has uncommitted changes, and
 * undoes everything when the tests of the project passed before and fail after.
 */
export async function applySafeFixesInCommit(
  root: string,
  files: Iterable<SourceFile> | AsyncIterable<SourceFile>,
  options: AnalyzeOptions = {},
  runTests?: RunTests,
): Promise<AppliedProjectFixes> {
  const notReady = gitNotReady(root);
  if (notReady) {
    return { refused: notReady, fixedFiles: [] };
  }
  const fixedFiles: AppliedProjectFixes["fixedFiles"] = [];
  const contents = new Map<string, string>();
  for await (const file of files) {
    if (skipReason(file.fileName, file.source)) {
      continue;
    }
    const fixed = await fixSource(file.source, file.language, { ...options, fileName: file.fileName });
    if (fixed.applied.length > 0) {
      contents.set(file.fileName, fixed.source);
      fixedFiles.push({ fileName: file.fileName, applied: fixed.applied });
    }
  }
  if (fixedFiles.length === 0) {
    return { refused: "no safe fix to apply", fixedFiles };
  }
  const undone = await applyChecked({ contents, deleted: [] }, runTests);
  return undone ? { refused: undone, fixedFiles: [] } : { commit: commitFiles(root, [...contents.keys()], FIX_COMMIT_MESSAGE), fixedFiles };
}
