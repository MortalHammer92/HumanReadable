#!/usr/bin/env node
import { promises as fs } from "node:fs";
import * as path from "node:path";
import {
  analyzeSource,
  ConfigError,
  configToAnalyzeOptions,
  findConfig,
  isIgnored,
  languageFromFileName,
  mergeAnalyzeOptions,
  type Issue,
} from "@humanreadable/core";
import { findSourceFiles } from "./files";
import { optionsHelp, parseArguments, UsageError } from "./options";

const VERSION = "0.1.0";

const USAGE = `HumanReadable ${VERSION}

Usage:
  humanreadable scan <path> [options]
  humanreadable --help
  humanreadable --version

Options for scan:
${optionsHelp()}

Settings can also be stored in a .humanreadable.json file at the root of the project.

Exit codes:
  0  no issues found
  1  issues found
  2  wrong usage or unexpected error`;

function formatIssue(filePath: string, issue: Issue): string {
  // Editors and terminals expect one-based lines and columns.
  const location = `${filePath}:${issue.start.row + 1}:${issue.start.column + 1}`;
  return `${location}  ${issue.ruleId} ${issue.ruleName}  ${issue.message}`;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

async function runScan(args: string[]): Promise<number> {
  const { paths, analyzeOptions } = parseArguments(args);
  if (paths.length !== 1 || paths[0] === undefined) {
    throw new UsageError("scan needs exactly one file or folder to check, e.g. `humanreadable scan .`");
  }
  // Settings from .humanreadable.json apply first; options typed on the command line win over them.
  const loaded = await findConfig(paths[0]);
  const options = mergeAnalyzeOptions(loaded ? configToAnalyzeOptions(loaded.config) : {}, analyzeOptions);
  const ignorePatterns = loaded?.config.ignore ?? [];
  let fileCount = 0;
  let issueCount = 0;
  for await (const filePath of findSourceFiles(paths[0])) {
    const language = languageFromFileName(filePath);
    if (!language || (loaded && isIgnored(filePath, loaded.directory, ignorePatterns))) {
      continue;
    }
    const source = await fs.readFile(filePath, "utf8");
    const issues = await analyzeSource(source, language, { ...options, fileName: filePath });
    const displayPath = path.relative(process.cwd(), filePath) || filePath;
    issues.forEach((issue) => console.log(formatIssue(displayPath, issue)));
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
    } else if (error instanceof ConfigError) {
      console.error(`Configuration error: ${error.message}`);
    } else {
      console.error(error instanceof Error ? error.message : error);
    }
    process.exitCode = 2;
  });
