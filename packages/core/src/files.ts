import { promises as fs } from "node:fs";
import * as path from "node:path";

// Folders that hold installed or generated code, not code written for the project.
export const IGNORED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  "vendor",
  ".venv",
  "venv",
  "__pycache__",
  ".humanreadable",
]);

/** Lists every file under `target`, code or not, skipping installed and generated folders. */
export async function* findAllFiles(target: string): AsyncGenerator<string> {
  const stats = await fs.stat(target);
  if (stats.isFile()) {
    yield target;
    return;
  }
  const directoryEntries = await fs.readdir(target, { withFileTypes: true });
  directoryEntries.sort((first, second) => first.name.localeCompare(second.name));
  for (const entry of directoryEntries) {
    const entryPath = path.join(target, entry.name);
    if (entry.isDirectory() && !IGNORED_DIRECTORIES.has(entry.name)) {
      yield* findAllFiles(entryPath);
    } else if (entry.isFile()) {
      yield entryPath;
    }
  }
}

/** Paths compared the way the file system does: Windows ignores the case of letters. */
export function pathKey(fileName: string): string {
  const normalized = path.normalize(fileName);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

/** Deletes a file that HumanReadable created, and the folders that hold nothing else. */
export async function removeOwnFile(root: string, name: string): Promise<void> {
  await fs.unlink(path.join(root, name));
  for (let folder = path.dirname(name); folder !== "."; folder = path.dirname(folder)) {
    // Refused when the folder still holds something, and its parents then do too.
    const isRemoved = await fs.rmdir(path.join(root, folder)).then(() => true, () => false);
    if (!isRemoved) {
      return;
    }
  }
}
