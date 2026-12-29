// Correcting an old project step by step: the next small batch, then the review of what was changed.
import * as path from "node:path";
import { agentPrompt, analyzeProject, nextSteps, reviewChanges, reviewMarkdown, testRunner, toAgentTasks, type Review, type RunTests } from "@humanreadable/core";
import { displayPath } from "./commands";
import { parseArguments, UsageError } from "./options";
import { loadProject, type LoadedProject } from "./project";

const DEFAULT_BATCH = 10;

/** The tests of the project, when its settings say how to run them. */
export function testsOf({ config }: LoadedProject): RunTests | undefined {
  const command = config?.config.testCommand;
  return config && command ? testRunner(config.directory, command) : undefined;
}

/** The most useful corrections, as instructions that a person or an AI can follow. */
export async function nextBatch(target: string, count = DEFAULT_BATCH): Promise<string> {
  const project = await loadProject(target, {});
  const report = await analyzeProject(project.files, project.options, undefined, path.resolve(target));
  const tasks = nextSteps(report.files, count).flatMap(({ file, issue }) => toAgentTasks(displayPath(file.fileName), [issue]));
  return tasks.length === 0 ? "Nothing to correct." : agentPrompt(tasks, Infinity, project.config?.config.testCommand);
}

/** `next`: a batch that fits in one sitting, instead of thousands of issues. */
export async function runNext(args: string[]): Promise<number> {
  const { paths, count } = parseArguments(args);
  console.log(await nextBatch(paths[0] ?? ".", count));
  return 0;
}

async function review(project: LoadedProject, root: string, since: string | undefined, runTests?: RunTests): Promise<Review> {
  return reviewChanges({ root, files: project.files, options: project.options, since, testCommand: project.config?.config.testCommand, runTests });
}

export async function reviewText(project: LoadedProject, root: string, { since }: { since?: string }): Promise<string> {
  return reviewMarkdown(root, await review(project, root, since));
}

/** `review`: what the last changes may have broken. Exit code 1 when the tests fail or a name that is gone is still used. */
export async function runReview(args: string[]): Promise<number> {
  const { paths, since, format, switches } = parseArguments(args, ["--tests"]);
  const root = path.resolve(paths[0] ?? ".");
  const project = await loadProject(root, {});
  const runTests = switches.has("--tests") ? testsOf(project) : undefined;
  if (switches.has("--tests") && !runTests) {
    throw new UsageError('--tests needs to know how to run the tests: add "testCommand": "npm test" to .humanreadable.json.');
  }
  const found = await review(project, root, since, runTests);
  console.log(format === "json" ? JSON.stringify(found, null, 2) : reviewMarkdown(root, found));
  return found.tests?.failure !== undefined || found.brokenUses.length > 0 ? 1 : 0;
}
