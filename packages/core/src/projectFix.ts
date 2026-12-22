import { promises as fs } from "node:fs";
import type { AnalyzeOptions } from "./analyze";
import type { SourceFile } from "./duplicates";
import { fixSource } from "./fixes/fixSource";
import { commitAll, gitNotReady } from "./git";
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
 * change can be undone with one `git revert`. Refuses when the repository has uncommitted changes.
 */
export async function applySafeFixesInCommit(
  root: string,
  files: Iterable<SourceFile> | AsyncIterable<SourceFile>,
  options: AnalyzeOptions = {},
): Promise<AppliedProjectFixes> {
  const notReady = gitNotReady(root);
  if (notReady) {
    return { refused: notReady, fixedFiles: [] };
  }
  const fixedFiles: AppliedProjectFixes["fixedFiles"] = [];
  for await (const file of files) {
    if (skipReason(file.fileName, file.source)) {
      continue;
    }
    const fixed = await fixSource(file.source, file.language, { ...options, fileName: file.fileName });
    if (fixed.applied.length > 0) {
      await fs.writeFile(file.fileName, fixed.source, "utf8");
      fixedFiles.push({ fileName: file.fileName, applied: fixed.applied });
    }
  }
  if (fixedFiles.length === 0) {
    return { refused: "no safe fix to apply", fixedFiles };
  }
  return { commit: commitAll(root, FIX_COMMIT_MESSAGE), fixedFiles };
}
