// The review of a batch of corrections: what changed, what may have changed the behavior, and what to read first.
import * as path from "node:path";
import type { AnalyzeOptions } from "./analyze";
import { addFacts, changedFacts, noFacts, readFacts, usesName, type FactChange, type FactKind, type Facts } from "./behavior";
import type { RunTests } from "./checkedChange";
import { firstStatement } from "./diagnosis";
import type { SourceFile } from "./duplicates";
import { pathKey } from "./files";
import { changedFiles, changedSince, git, lineChanges, textAtRevision, type ChangesSince } from "./git";
import { languageFromFileName } from "./languages";
import { analyzeProject } from "./project";
import { compareWithRevision, type RevisionComparison } from "./since";

export interface ReviewedFile {
  /** Path from the root of the project, with "/" between folders. */
  name: string;
  addedLines: number;
  removedLines: number;
  /** What is gone, new or written fewer times in this file, and is not found again in the other changed files. */
  factCount: number;
}

export interface BrokenUse {
  name: string;
  file: string;
  line: number;
}

export interface Review {
  since: string;
  /** The files where the behavior may have changed come first. */
  files: ReviewedFile[];
  facts: FactChange[];
  /** Functions and classes that are gone, but that some code still uses. */
  brokenUses: BrokenUse[];
  comparison: RevisionComparison;
  /** Undefined when the tests were not run. */
  tests?: { failure?: string };
  /** How this project runs its tests, when its settings say so. */
  testCommand?: string;
}

// Shorter names are found everywhere by chance.
const MIN_SEARCHED_NAME = 4;
const LISTED_FACTS = 30;
const LISTED_ISSUES = 25;
const SHOWN_TEXT_LENGTH = 70;

function relativeName(root: string, fileName: string): string {
  return path.relative(root, fileName).split(path.sep).join("/");
}

async function findBrokenUses(root: string, files: readonly SourceFile[], names: readonly string[]): Promise<BrokenUse[]> {
  const found: BrokenUse[] = [];
  for (const file of files) {
    for (const name of names.filter((searched) => file.source.includes(searched))) {
      const line = await usesName(file.source, file.language, name);
      if (line !== undefined) {
        found.push({ name, file: relativeName(root, file.fileName), line });
      }
    }
  }
  return found;
}

export interface ReviewInput {
  root: string;
  /** Every file of the project, as it is now. */
  files: readonly SourceFile[];
  options: AnalyzeOptions;
  /** By default, what is not committed yet, or else the last commit. */
  since?: string;
  testCommand?: string;
  runTests?: RunTests;
}

async function latestWork(root: string): Promise<string> {
  if ((await changedFiles(root)).length > 0 || git(root, ["status", "--porcelain"]) !== "") {
    return "HEAD";
  }
  return git(root, ["rev-list", "--count", "HEAD"]) === "1" ? "HEAD" : "HEAD~1";
}

interface ComparedFacts {
  total: FactChange[];
  byFile: { name: string; changes: FactChange[] }[];
}

/** The facts of the changed files, before and after. */
async function compareFacts(root: string, changed: readonly SourceFile[], { base, oldNames, deletedNames }: ChangesSince): Promise<ComparedFacts> {
  const [before, after] = [noFacts(), noFacts()];
  const factsOf = async (oldName: string | undefined): Promise<Facts> => {
    const language = oldName === undefined ? undefined : languageFromFileName(oldName);
    const text = oldName === undefined ? undefined : textAtRevision(root, base, oldName);
    return language && text !== undefined ? readFacts(text, language) : noFacts();
  };
  const byFile: ComparedFacts["byFile"] = [];
  for (const file of changed) {
    const earlier = await factsOf(oldNames.get(pathKey(path.resolve(file.fileName))));
    const current = await readFacts(file.source, file.language);
    addFacts(before, earlier);
    addFacts(after, current);
    byFile.push({ name: relativeName(root, file.fileName), changes: changedFacts(earlier, current) });
  }
  for (const name of deletedNames) {
    addFacts(before, await factsOf(name));
  }
  return { total: changedFacts(before, after), byFile };
}

/** Compares the project with a revision: `HEAD` reviews what is not committed yet, `HEAD~1` the last commit too. */
export async function reviewChanges({ root, files, options, since: asked, testCommand, runTests }: ReviewInput): Promise<Review> {
  const since = asked ?? (await latestWork(root));
  const changes = await changedSince(root, since);
  const changed = files.filter((file) => changes.oldNames.has(pathKey(path.resolve(file.fileName))));
  const { total: facts, byFile } = await compareFacts(root, changed, changes);
  const telling = new Set(facts.map(({ kind, fact }) => `${kind} ${fact}`));
  const gone = facts.filter(({ kind, after: later, fact }) => kind === "definition" && later === 0 && fact.length >= MIN_SEARCHED_NAME);
  // Git does not count the lines of the files that it does not follow yet.
  const lineCounts = new Map(changed.map((file) => [relativeName(root, file.fileName), file.source.split("\n").length - 1]));
  const lines = await lineChanges(root, changes.base);
  const reviewed = byFile.map(({ name, changes: ownChanges }) => ({
    name,
    ...(lines.get(pathKey(path.resolve(root, name))) ?? { addedLines: lineCounts.get(name) ?? 0, removedLines: 0 }),
    factCount: ownChanges.filter(({ kind, fact }) => telling.has(`${kind} ${fact}`)).length,
  }));
  return {
    since,
    files: reviewed.sort((first, second) => second.factCount - first.factCount || first.name.localeCompare(second.name)),
    facts,
    brokenUses: await findBrokenUses(root, files, gone.map(({ fact }) => fact)),
    comparison: await compareWithRevision(root, await analyzeProject(changed, options, undefined, root), options, since),
    testCommand,
    ...(runTests ? { tests: { failure: await runTests() } } : {}),
  };
}

const FACT_NAMES: Record<FactKind, string> = { definition: "function or class", text: "text", number: "number", call: "call to", property: "property", operator: "operator" };

function counted(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** A piece of code between backticks, on one line, whatever it holds. */
function quoted(code: string): string {
  const line = code.replace(/\s+/g, " ").replace(/`/g, "'");
  return `\`${line.length > SHOWN_TEXT_LENGTH ? `${line.slice(0, SHOWN_TEXT_LENGTH)}…` : line}\``;
}

function factLine({ kind, fact, before, after }: FactChange): string {
  const isCounted = before > 0 && after > 0;
  const change = isCounted ? `written ${before} times before, ${after} now` : after === 0 ? "gone" : "new";
  return `- ${FACT_NAMES[kind]} ${quoted(fact)}: ${change}`;
}

function listed(lines: readonly string[], limit: number): string {
  const left = lines.length - limit;
  return [...lines.slice(0, limit), ...(left > 0 ? [`- and ${left} more`] : [])].join("\n");
}

function testLine(review: Review): string {
  if (!review.tests) {
    return `Tests: not run. Run them${review.testCommand ? ` (${quoted(review.testCommand)})` : ""} before accepting these changes.`;
  }
  return review.tests.failure === undefined ? "Tests: they pass." : `Tests: **they fail**.\n\n\`\`\`\n${review.tests.failure.replace(/```/g, "'''")}\n\`\`\``;
}

function verdict(review: Review): string {
  if (review.tests?.failure !== undefined || review.brokenUses.length > 0) {
    return "**Something is probably broken: see below.**";
  }
  return review.facts.length === 0
    ? "The same texts, numbers, calls and operators are in the code before and after. That is a good sign, not a proof."
    : `**${counted(review.facts.length, "difference")} to explain**: a correction for readability should not need them, or should have a clear reason.`;
}

function issueLines({ comparison }: Review, root: string): string[] {
  return comparison.files.flatMap((file) =>
    file.issues.map((issue) => `- \`${relativeName(root, file.fileName)}:${issue.start.row + 1}\` ${firstStatement(issue.message)} (${issue.ruleId})`));
}

/** The review as a short text that a person or an AI reads before the diff. */
export function reviewMarkdown(root: string, review: Review): string {
  const { comparison, files } = review;
  if (files.length === 0 && review.facts.length === 0) {
    return `# Review\n\nNo code file changed since \`${review.since}\`.`;
  }
  const score = comparison.scoreBefore === undefined ? `${comparison.scoreAfter}/100` : `${comparison.scoreBefore} → ${comparison.scoreAfter}/100`;
  const added = issueLines(review, root);
  const section = (title: string, text: string, isShown: boolean): string[] => (isShown ? [`## ${title}`, text] : []);
  return [
    `# Review of the changes since \`${review.since}\``,
    verdict(review),
    testLine(review),
    `Readability of the changed files: ${score}, ${comparison.removedTotal} issues gone, ${comparison.addedTotal} added.`,
    ...section("Gone, but still used", listed(review.brokenUses.map(({ name, file, line }) => `- \`${name}\` in \`${file}:${line}\``), LISTED_FACTS), review.brokenUses.length > 0),
    ...section("Differences to explain", listed(review.facts.map(factLine), LISTED_FACTS), review.facts.length > 0),
    ...section("New issues", listed(added, LISTED_ISSUES), added.length > 0),
    ...section("Files to read, in this order", files.map((file) => `- \`${file.name}\` (+${file.addedLines} −${file.removedLines})${file.factCount > 0 ? `, ${counted(file.factCount, "difference")}` : ""}`).join("\n"), files.length > 0),
    "## How to review",
    `Read \`git diff ${review.since} -- <file>\` for each file. For each difference above, say whether it is explained by the correction or changes what the program does. ` +
      "Check that names tell the truth, that conditions kept their meaning, and that nothing happens in another order. Change nothing: list what must be corrected, with the file and the line, or say that the batch can be accepted.",
  ].join("\n\n");
}
