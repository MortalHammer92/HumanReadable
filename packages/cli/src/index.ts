#!/usr/bin/env node
import { ConfigError } from "@humanreadable/core";
import { runClean } from "./clean";
import { runFix, runInit, runReport, runScan, VERSION } from "./commands";
import { runBaseline } from "./compare";
import { runGuide } from "./guide";
import { startLanguageServer } from "./lsp";
import { startMcpServer } from "./mcp";
import { runNext, runReview } from "./review";
import { optionsHelp, UsageError } from "./options";

const USAGE = `HumanReadable ${VERSION}

Usage:
  humanreadable scan [path] [options]    list every issue (exit code 1 if there are any)
  humanreadable report [path] [options]  readability score and the files to look at first
  humanreadable guide [path]             where to start reading: entry points, central files, folders
  humanreadable baseline [path]          take a picture of the project; then \`scan --new\` and
                                         \`report --new\` only show what was added since
  humanreadable next [path] [--count 10] the next small batch of corrections, as instructions for a person or an AI
  humanreadable review [path] [--tests]  what the last changes may have broken: texts, numbers, calls and
                                         comparisons that changed, names gone but still used; --tests also runs
                                         the "testCommand" of .humanreadable.json (exit code 1 when it fails)
  humanreadable fix [path] [--dry-run] [--diff]
                                         apply every safe fix (comments, renames, nesting); --diff shows
                                         each change, --dry-run only previews
  humanreadable clean [path] [--apply]   find unused files, functions, copies and data; --apply removes
                                         the safe part in one git commit (undo with git revert)
  humanreadable init [path]              learn the project's naming habits into .humanreadable.json
  humanreadable lsp                      language server (LSP) for any editor, over stdin/stdout
  humanreadable mcp                      MCP server for AI coding agents (Claude Code, Codex, Gemini…)
  humanreadable --help
  humanreadable --version

Options:
${optionsHelp()}
  --since <revision>             review compares with it (default: what is not committed yet, or else the
                                 last commit); scan and report only show what was added since a branch, a tag or a
                                 commit; \`report --since main\` sums up a pull request
  --format text|json|sarif|agent output format (default: text). sarif is read by GitHub code scanning;
                                 agent gives each issue as a task an AI coding agent can follow

Settings can also be stored in a .humanreadable.json file at the root of the project.

Exit codes:
  0  no issues found
  1  issues found
  2  wrong usage or unexpected error`;

/** Servers run until their client closes the connection: the returned promise never settles. */
function serve(start: () => void): Promise<number> {
  start();
  return new Promise<number>(() => undefined);
}

const COMMANDS: Record<string, (args: string[]) => Promise<number>> = {
  lsp: () => serve(() => startLanguageServer(process.stdin, process.stdout, VERSION, () => process.exit(0))),
  mcp: () => serve(() => startMcpServer(process.stdin, process.stdout, VERSION)),
  scan: runScan,
  guide: runGuide,
  next: runNext,
  review: runReview,
  baseline: runBaseline,
  report: runReport,
  init: runInit,
  clean: runClean,
  fix: runFix,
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
