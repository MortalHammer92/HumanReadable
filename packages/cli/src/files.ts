import { promises as fs } from "node:fs";
import * as path from "node:path";
import { languageFromFileName } from "@humanreadable/core";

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
]);

/** Lists the supported source files in a file or folder, skipping installed and generated code. */
export async function* findSourceFiles(target: string): AsyncGenerator<string> {
  const stats = await fs.stat(target);
  if (stats.isFile()) {
    if (languageFromFileName(target)) {
      yield target;
    }
    return;
  }
  const directoryEntries = await fs.readdir(target, { withFileTypes: true });
  directoryEntries.sort((first, second) => first.name.localeCompare(second.name));
  for (const entry of directoryEntries) {
    const entryPath = path.join(target, entry.name);
    if (entry.isDirectory() && !IGNORED_DIRECTORIES.has(entry.name)) {
      yield* findSourceFiles(entryPath);
    } else if (entry.isFile() && languageFromFileName(entry.name)) {
      yield entryPath;
    }
  }
}
