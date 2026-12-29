import type { AnalyzeOptions } from "@humanreadable/core";

/** A mistake in the command line: the message is shown with the usage help. */
export class UsageError extends Error {}

interface OptionSpec {
  flag: string;
  /** How the value is shown in the help, e.g. "<number>". */
  valueLabel: string;
  help: string;
  apply(options: AnalyzeOptions, text: string): void;
}

function parsePositiveInteger(flag: string, text: string): number {
  const parsed = Number(text);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new UsageError(`${flag} needs a whole number greater than 0.`);
  }
  return parsed;
}

function parseList(flag: string, text: string, example: string): string[] {
  const parts = text.split(",").map((part) => part.trim()).filter((part) => part !== "");
  if (parts.length === 0) {
    throw new UsageError(`${flag} needs a list separated by commas, e.g. ${example}`);
  }
  return parts;
}

/** Every option that changes the analysis. Adding an option means adding one entry here. */
export const ANALYSIS_OPTIONS: OptionSpec[] = [
  {
    flag: "--max-function-lines",
    valueLabel: "<number>",
    help: "longest allowed function, in lines (default: 40)",
    apply: (options, text) => {
      options.maxFunctionLines = parsePositiveInteger("--max-function-lines", text);
    },
  },
  {
    flag: "--max-file-lines",
    valueLabel: "<number>",
    help: "longest allowed file, in lines of code (default: 500)",
    apply: (options, text) => {
      options.maxFileLines = parsePositiveInteger("--max-file-lines", text);
    },
  },
  {
    flag: "--max-parameters",
    valueLabel: "<number>",
    help: "how many values a function can need in the right order (default: 6)",
    apply: (options, text) => {
      options.maxParameters = parsePositiveInteger("--max-parameters", text);
    },
  },
  {
    flag: "--max-nesting-depth",
    valueLabel: "<number>",
    help: "deepest allowed nesting inside a function (default: 3)",
    apply: (options, text) => {
      options.maxNestingDepth = parsePositiveInteger("--max-nesting-depth", text);
    },
  },
  {
    flag: "--allowed-names",
    valueLabel: "<names>",
    help: "names HR003 must accept, separated by commas (e.g. df,np)",
    apply: (options, text) => {
      options.allowedNames = parseList("--allowed-names", text, "df,np");
    },
  },
  {
    flag: "--allowed-numbers",
    valueLabel: "<numbers>",
    help: "numbers HR004 accepts without a name (default: -1,0,1,2,10,100)",
    apply: (options, text) => {
      const numbers = parseList("--allowed-numbers", text, "0,1,60").map(Number);
      if (numbers.some((parsed) => Number.isNaN(parsed))) {
        throw new UsageError("--allowed-numbers only accepts numbers, e.g. 0,1,60");
      }
      options.allowedNumbers = numbers;
    },
  },
];

export type OutputFormat = "text" | "json" | "sarif" | "agent" | "markdown";

export interface ParsedArguments {
  paths: string[];
  analyzeOptions: AnalyzeOptions;
  format: OutputFormat;
  /** Branch, tag or commit to compare with (`--since main`). */
  since?: string;
  /** How many corrections a batch holds (`--count 5`). */
  count?: number;
  /** Options without a value, like `--safe`. */
  switches: Set<string>;
}

const FORMATS: readonly OutputFormat[] = ["text", "json", "sarif", "agent", "markdown"];

function parseFormat(text: string): OutputFormat {
  const format = FORMATS.find((known) => known === text);
  if (!format) {
    throw new UsageError(`--format accepts ${FORMATS.join(", ")}.`);
  }
  return format;
}

/** Splits the command-line arguments into paths, analysis options and switches. */
export function parseArguments(args: string[], allowedSwitches: readonly string[] = []): ParsedArguments {
  const parsed: ParsedArguments = { paths: [], analyzeOptions: {}, format: "text", switches: new Set() };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index] ?? "";
    const spec = ANALYSIS_OPTIONS.find((candidate) => candidate.flag === argument);
    if (spec) {
      spec.apply(parsed.analyzeOptions, args[index + 1] ?? "");
      index += 1;
    } else if (argument === "--format") {
      parsed.format = parseFormat(args[index + 1] ?? "");
      index += 1;
    } else if (argument === "--count") {
      parsed.count = parsePositiveInteger("--count", args[index + 1] ?? "");
      index += 1;
    } else if (argument === "--since") {
      parsed.since = args[index + 1];
      index += 1;
      if (!parsed.since || parsed.since.startsWith("--")) {
        throw new UsageError("--since needs a branch, a tag or a commit, e.g. --since main");
      }
    } else if (allowedSwitches.includes(argument)) {
      parsed.switches.add(argument);
    } else if (argument.startsWith("--")) {
      throw new UsageError(`Unknown option: ${argument}`);
    } else {
      parsed.paths.push(argument);
    }
  }
  return parsed;
}

/** The options part of the help text, aligned in two columns. */
export function optionsHelp(): string {
  const labels = ANALYSIS_OPTIONS.map((spec) => `${spec.flag} ${spec.valueLabel}`);
  const width = Math.max(...labels.map((label) => label.length)) + 2;
  return labels.map((label, index) => `  ${label.padEnd(width)}${ANALYSIS_OPTIONS[index]?.help ?? ""}`).join("\n");
}
