// Checks a file right after an AI agent changed it, and says only what this change added.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { instructionFor } from "./agent";
import { analyzeSource } from "./analyze";
import { configToAnalyzeOptions, findConfig, isIgnored } from "./config";
import { DIAGNOSIS_FOLDER, firstStatement } from "./diagnosis";
import { committedText } from "./git";
import { skipReason } from "./handwritten";
import { languageFromFileName } from "./languages";
import type { Issue } from "./types";

/** What agents send after a tool ran. Each one names things its own way, so every field is optional. */
export interface ToolReport {
  hook_event_name?: string;
  session_id?: string;
  cwd?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
}

// More would push the agent away from its real task.
const MAX_SHOWN_ISSUES = 8;
const MAX_CHECKED_FILES = 10;
const TOLD_FILE = "told.json";
const READ_ONLY_TOOL = /^(read|view|read_file|grep|glob|ls|list_directory|search_file_content)$/i;
const PATCHED_FILE = /^\*\*\* (?:Add File|Update File|Move to): (.+)$/gm;

function textOf(toolInput: Record<string, unknown>, ...names: string[]): string | undefined {
  return names.map((name) => toolInput[name]).find((content): content is string => typeof content === "string");
}

/** The files a tool changed: one path for most tools, or every file of a patch. */
export function editedFiles(report: ToolReport, root: string): string[] {
  const toolInput = report.tool_input ?? {};
  if (READ_ONLY_TOOL.test(report.tool_name ?? "")) {
    return [];
  }
  const single = textOf(toolInput, "file_path", "path", "filePath", "absolute_path");
  const patch = textOf(toolInput, "command", "patch", "input") ?? "";
  const names = single ? [single] : [...patch.matchAll(PATCHED_FILE)].map(([, name = ""]) => name.trim());
  const isInside = (fileName: string): boolean => !path.relative(root, fileName).startsWith("..") && !path.isAbsolute(path.relative(root, fileName));
  return [...new Set(names.map((name) => path.resolve(report.cwd ?? root, name)))].filter(isInside).slice(0, MAX_CHECKED_FILES);
}

/** The file as it was before the change: undone from the change itself when possible, else the last commit. */
function textBefore(report: ToolReport, current: string, fileName: string): string | undefined {
  const toolInput = report.tool_input ?? {};
  const [oldText, newText] = [textOf(toolInput, "old_string"), textOf(toolInput, "new_string")];
  const isUndoable = oldText !== undefined && newText && current.split(newText).length === 2;
  // A function, not a text: `$&` in the old code must not be read as a replacement pattern.
  return isUndoable ? current.replace(newText, () => oldText) : committedText(fileName);
}

/** What stays the same when the code around an issue moves or grows: its rule and the name it is about. */
function identity(issue: Issue): string {
  const about = /"([^"]+)"/.exec(issue.message)?.[1] ?? firstStatement(issue.message);
  return `${issue.ruleId} ${about}`;
}

/** The issues of `after` that `before` did not have. Two equal issues need two in `before`. */
export function addedIssues(before: readonly Issue[], after: readonly Issue[]): Issue[] {
  const known = new Map<string, number>();
  before.forEach((issue) => known.set(identity(issue), (known.get(identity(issue)) ?? 0) + 1));
  return after.filter((issue) => {
    const left = known.get(identity(issue)) ?? 0;
    known.set(identity(issue), left - 1);
    return left <= 0;
  });
}

/** Issues already told in this session: repeating them would only distract an agent that chose to keep them. */
async function notToldYet(root: string, session: string, fileName: string, issues: readonly Issue[]): Promise<Issue[]> {
  const toldFile = path.join(root, DIAGNOSIS_FOLDER, TOLD_FILE);
  const saved = await fs.readFile(toldFile, "utf8").then((text) => JSON.parse(text) as { session?: string; told?: string[] }).catch(() => undefined);
  const told = new Set(saved?.session === session ? saved.told : []);
  const nameInList = (issue: Issue): string => `${path.relative(root, fileName)} ${identity(issue)}`;
  const fresh = issues.filter((issue) => !told.has(nameInList(issue)));
  fresh.forEach((issue) => told.add(nameInList(issue)));
  if (fresh.length > 0) {
    await fs.writeFile(toldFile, JSON.stringify({ session, told: [...told] })).catch(() => undefined);
  }
  return fresh;
}

async function issuesAddedTo(fileName: string, report: ToolReport, root: string): Promise<Issue[]> {
  const language = languageFromFileName(fileName);
  const current = language && (await fs.readFile(fileName, "utf8").catch(() => undefined));
  const config = await findConfig(fileName);
  const isLeftOut = config !== undefined && isIgnored(fileName, config.directory, config.config.ignore ?? []);
  if (!language || current === undefined || isLeftOut || skipReason(fileName, current)) {
    return [];
  }
  const options = { ...(config ? configToAnalyzeOptions(config.config) : {}), fileName };
  const before = textBefore(report, current, fileName);
  const isNewFile = before === undefined && textOf(report.tool_input ?? {}, "old_string") === undefined;
  if (before === undefined && !isNewFile) {
    return [];
  }
  const known = before === undefined ? [] : await analyzeSource(before, language, options);
  return addedIssues(known, await analyzeSource(current, language, options));
}

function describe(root: string, fileName: string, issues: readonly Issue[]): string {
  const mostSeriousFirst = [...issues].sort((first, second) => Number(second.severity === "warning") - Number(first.severity === "warning"));
  const shown = mostSeriousFirst.slice(0, MAX_SHOWN_ISSUES);
  const lines = shown.map((issue) => `- Line ${issue.start.row + 1}: ${firstStatement(issue.message)}.`);
  const advice = [...new Set(shown.map((issue) => issue.ruleId))].map((ruleId) => `- ${ruleId}: ${instructionFor(ruleId)}`);
  const left = issues.length - shown.length;
  return [
    `This change to ${path.relative(root, fileName).split(path.sep).join("/")} added ${issues.length} readability ${issues.length === 1 ? "issue" : "issues"}:`,
    ...lines,
    ...(left > 0 ? [`- And ${left} more.`] : []),
    "What helps:",
    ...advice,
  ].join("\n");
}

/** What to tell an agent after its change, or undefined when the change added no issue. */
export async function checkEdit(report: ToolReport, root: string): Promise<string | undefined> {
  const parts: string[] = [];
  for (const fileName of editedFiles(report, root)) {
    const issues = await notToldYet(root, report.session_id ?? "", fileName, await issuesAddedTo(fileName, report, root));
    if (issues.length > 0) {
      parts.push(describe(root, fileName, issues));
    }
  }
  if (parts.length === 0) {
    return undefined;
  }
  return `HumanReadable checked this change.\n${parts.join("\n\n")}\nEach one is mentioned once. Some can be deliberate choices of the project.`;
}
