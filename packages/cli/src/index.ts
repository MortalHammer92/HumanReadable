#!/usr/bin/env node
import { ConfigError } from "@humanreadable/core";
import { runInit, runReport, runScan } from "./commands";
import { optionsHelp, UsageError } from "./options";

const VERSION = "0.2.0";

const USAGE = `HumanReadable ${VERSION}

Usage:
  humanreadable scan [path] [options]    list every issue (exit code 1 if there are any)
  humanreadable report [path] [options]  readability score and the files to look at first
  humanreadable init [path]              learn the project's naming habits into .humanreadable.json
  humanreadable --help
  humanreadable --version

Options:
${optionsHelp()}
  --format text|json             output format (default: text)

Settings can also be stored in a .humanreadable.json file at the root of the project.

Exit codes:
  0  no issues found
  1  issues found
  2  wrong usage or unexpected error`;

const COMMANDS: Record<string, (args: string[]) => Promise<number>> = {
  scan: runScan,
  report: runReport,
  init: runInit,
};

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
  const run = COMMANDS[command];
  if (!run) {
    throw new UsageError(`Unknown command: ${command}`);
  }
  return run(rest);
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
