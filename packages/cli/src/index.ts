#!/usr/bin/env node
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { analyzeSource, languageFromFileName, type AnalyzeOptions, type Issue } from "@humanreadable/core";

const VERSION = "0.1.0";

const USAGE = `HumanReadable ${VERSION}

Usage:
  humanreadable scan <path> [options]
  humanreadable --help
  humanreadable --version

Options for scan:
  --max-function-lines <number>  longest allowed function, in lines (default: 40)
  --max-nesting-depth <number>   deepest allowed nesting inside a function (default: 3)
  --allowed-names <names>        names HR003 must accept, separated by commas (e.g. df,np)
  --allowed-numbers <numbers>    numbers HR004 accepts without a name (default: -1,0,1,2,10,100)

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
  analyzeOptions: AnalyzeOptions;
}

type NumberSetting = "maxFunctionLines" | "maxNestingDepth";

// Each command-line option that takes a number, and the analysis setting it fills.
const NUMBER_OPTIONS: Record<string, NumberSetting> = {
  "--max-function-lines": "maxFunctionLines",
  "--max-nesting-depth": "maxNestingDepth",
};

function parseScanArguments(args: string[]): ScanOptions {
  let target: string | undefined;
  const analyzeOptions: AnalyzeOptions = {};

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    const setting = argument === undefined ? undefined : NUMBER_OPTIONS[argument];
    if (setting) {
      const value = Number(args[index + 1]);
      if (!Number.isInteger(value) || value < 1) {
        throw new UsageError(`${argument} needs a whole number greater than 0.`);
      }
      analyzeOptions[setting] = value;
      index += 1;
    } else if (argument === "--allowed-names") {
      const names = (args[index + 1] ?? "").split(",").map((name) => name.trim()).filter((name) => name !== "");
      if (names.length === 0) {
        throw new UsageError("--allowed-names needs a list of names separated by commas, e.g. df,np");
      }
      analyzeOptions.allowedNames = names;
      index += 1;
    } else if (argument === "--allowed-numbers") {
      const numbers = (args[index + 1] ?? "").split(",").filter((text) => text.trim() !== "").map(Number);
      if (numbers.length === 0 || numbers.some((value) => Number.isNaN(value))) {
        throw new UsageError("--allowed-numbers needs a list of numbers separated by commas, e.g. 0,1,60");
      }
      analyzeOptions.allowedNumbers = numbers;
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
  return { target, analyzeOptions };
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
    const issues = await analyzeSource(source, language, options.analyzeOptions);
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
