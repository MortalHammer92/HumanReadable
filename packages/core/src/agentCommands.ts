// What an AI agent can run by itself in a connected project: fix or check a few files, with a short answer.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { analyzeSource, type AnalyzeOptions } from "./analyze";
import { configToAnalyzeOptions, findConfig, isIgnored, isProtected } from "./config";
import { firstStatement } from "./diagnosis";
import type { SourceFile } from "./duplicates";
import { findAllFiles } from "./files";
import { gitIgnoredFiles } from "./git";
import { buildGuide, guideMarkdown } from "./guide";
import { fixSource } from "./fixes/fixSource";
import { skipReason } from "./handwritten";
import { languageFromFileName } from "./languages";
import { reviewChanges, reviewMarkdown } from "./review";
import type { LanguageSpec } from "./types";

const USAGE = "Usage: node .humanreadable/run.cjs fix|scan <file> [<file>...], or node .humanreadable/run.cjs guide|review";

export interface ReadableFile {
  source: string;
  language: LanguageSpec;
  options: AnalyzeOptions;
}

/** A file with the settings of its project, or undefined when HumanReadable has nothing to say about it. */
export async function readForAnalysis(fileName: string): Promise<ReadableFile | undefined> {
  const language = languageFromFileName(fileName);
  const source = language && (await fs.readFile(fileName, "utf8").catch(() => undefined));
  const config = await findConfig(fileName);
  const isLeftOut = config !== undefined && isIgnored(fileName, config.directory, config.config.ignore ?? []);
  if (!language || source === undefined || isLeftOut || skipReason(fileName, source)) {
    return undefined;
  }
  return { language, source, options: { ...(config ? configToAnalyzeOptions(config) : {}), fileName } };
}

async function fixFile(fileName: string, file: ReadableFile): Promise<string[]> {
  if (isProtected(fileName, file.options)) {
    return ["protected by the settings of the project: do not change it"];
  }
  const fixed = await fixSource(file.source, file.language, file.options);
  if (fixed.applied.length === 0) {
    return ["no automatic fix"];
  }
  await fs.writeFile(fileName, fixed.source, "utf8");
  return [`automatic fixes applied: ${fixed.applied.length}`, ...fixed.applied.map((applied) => `- ${applied}`)];
}

async function scanFile(file: ReadableFile): Promise<string[]> {
  const issues = await analyzeSource(file.source, file.language, file.options);
  const lines = issues.map((issue) => `- Line ${issue.start.row + 1}, ${issue.ruleId}${issue.fix?.safety === "safe" ? " (automatic)" : ""}: ${firstStatement(issue.message)}`);
  return [issues.length === 0 ? "no issue left" : `issues: ${issues.length}`, ...lines];
}

/** What the changes that are not committed yet, or else the last commit, may have broken. */
async function review(root: string): Promise<string> {
  const config = await findConfig(root);
  const files: SourceFile[] = [];
  for await (const file of readProjectFiles(root)) {
    files.push(file);
  }
  const options = config ? configToAnalyzeOptions(config) : {};
  return reviewMarkdown(root, await reviewChanges({ root, files, options, testCommand: config?.config.testCommand }));
}

/** The code of the project, one file at a time, without what its settings or git leave out. */
async function* readProjectFiles(root: string): AsyncGenerator<SourceFile> {
  const fileNames: string[] = [];
  for await (const fileName of findAllFiles(root)) {
    fileNames.push(fileName);
  }
  const ignored = await gitIgnoredFiles(root, fileNames);
  for (const fileName of fileNames.filter((name) => !ignored.has(name))) {
    const file = await readForAnalysis(fileName);
    if (file) {
      yield { fileName, source: file.source, language: file.language };
    }
  }
}

/** Runs `fix` or `scan` on files of the project, writes its `guide` or the `review` of the last changes, and gives back the text to print. */
export async function runAgentCommand(root: string, [command, ...names]: readonly string[]): Promise<string> {
  if (command === "guide") {
    return guideMarkdown(await buildGuide(root, readProjectFiles(root)));
  }
  if (command === "review") {
    return review(root);
  }
  if ((command !== "fix" && command !== "scan") || names.length === 0) {
    return USAGE;
  }
  const answers: string[] = [];
  for (const name of names) {
    const fileName = path.resolve(root, name);
    const isOutside = /^\.\.([\\/]|$)/.test(path.relative(root, fileName)) || path.isAbsolute(path.relative(root, fileName));
    const file = isOutside ? undefined : await readForAnalysis(fileName);
    const [first = "", ...details] = file ? await (command === "fix" ? fixFile(fileName, file) : scanFile(file)) : ["left out (not in this project, not supported, generated, or ignored)"];
    answers.push([`${name}: ${first}`, ...details].join("\n"));
  }
  return answers.join("\n");
}
