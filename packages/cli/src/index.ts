#!/usr/bin/env node
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { analyzeSource, languageFromFileName, type Issue } from "@humanreadable/core";

const VERSION = "0.1.0";

const USAGE = `HumanReadable ${VERSION}

Usage:
  humanreadable scan <path> [--max-function-lines <number>]
  humanreadable --help
  humanreadable --version

Exit codes:
  0  no issues found
  1  issues found
  2  wrong usage or unexpected error`;

// Folders that hold installed or generated code, not code written for the project.
const IGNORED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
  "vendor",
  ".venv",
  "venv",
  "__pycache__",
]);

class UsageError extends Error {}

interface ScanOptions {
  target: string;
  maxFunctionLines?: number;
}

function parseScanArguments(args: string[]): ScanOptions {
  let target: string | undefined;
  let maxFunctionLines: number | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--max-function-lines") {
      const value = Number(args[index + 1]);
      if (!Number.isInteger(value) || value < 1) {
        throw new UsageError("--max-function-lines needs a whole number greater than 0.");
      }
      maxFunctionLines = value;
      index += 1;
    } else if (argument?.startsWith("--")) {
      throw new UsageError(`Unknown option: ${argument}`);
    } else if (target === undefined) {
      target = argument;
    } else {
      throw new UsageError("scan takes only one path.");
    }
  }

  if (target === undefined) {
    throw new UsageError("scan needs a file or folder to check, e.g. `humanreadable scan .`");
  }
  return { target, maxFunctionLines };
}

/** Lists the supported source files in a file or folder, skipping installed and generated code. */
async function* findSourceFiles(target: string): AsyncGenerator<string> {
  const stats = await fs.stat(target);
  if (stats.isFile()) {
    if (languageFromFileName(target)) {
      yield target;
    }
    return;
  }
  const entries = await fs.readdir(target, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const entryPath = path.join(target, entry.name);
    if (entry.isDirectory() && !IGNORED_DIRECTORIES.has(entry.name)) {
      yield* findSourceFiles(entryPath);
    } else if (entry.isFile() && languageFromFileName(entry.name)) {
      yield entryPath;
    }
  }
}

function formatIssue(filePath: string, issue: Issue): string {
  // Editors and terminals expect one-based lines and columns.
  const location = `${filePath}:${issue.start.row + 1}:${issue.start.column + 1}`;
  return `${location}  ${issue.ruleId} ${issue.ruleName}  ${issue.message}`;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

async function runScan(args: string[]): Promise<number> {
  const options = parseScanArguments(args);
  let fileCount = 0;
  let issueCount = 0;

  for await (const filePath of findSourceFiles(options.target)) {
    const language = languageFromFileName(filePath);
    if (!language) {
      continue;
    }
    const source = await fs.readFile(filePath, "utf8");
    const issues = await analyzeSource(source, language, { maxFunctionLines: options.maxFunctionLines });
    const displayPath = path.relative(process.cwd(), filePath) || filePath;
    for (const issue of issues) {
      console.log(formatIssue(displayPath, issue));
    }
    fileCount += 1;
    issueCount += issues.length;
  }

  console.log(`\nChecked ${plural(fileCount, "file")}, found ${plural(issueCount, "issue")}.`);
  return issueCount > 0 ? 1 : 0;
}

async function main(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  if (command === undefined || command === "--help" || command === "-h") {
    console.log(USAGE);
    return 0;
  }
  if (command === "--version" || command === "-v") {
    console.log(VERSION);
    return 0;
  }
  if (command === "scan") {
    return runScan(rest);
  }
  throw new UsageError(`Unknown command: ${command}`);
}

main(process.argv.slice(2))
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((error: unknown) => {
    if (error instanceof UsageError) {
      console.error(`${error.message}\n\n${USAGE}`);
    } else {
      console.error(error instanceof Error ? error.message : error);
    }
    process.exitCode = 2;
  });
