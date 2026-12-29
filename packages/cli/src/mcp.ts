import type { Readable, Writable } from "node:stream";
import * as path from "node:path";
import { agentReport, analyzeProject, applySafeCleanup, buildGuide, guideMarkdown, toAgentTasks } from "@humanreadable/core";
import { cleanupPlanFor } from "./clean";
import { applySafeFixes, displayPath } from "./commands";
import { loadProject } from "./project";
import { nextBatch, reviewText } from "./review";
import { MethodNotFound, RpcConnection } from "./rpc";

// The newest Model Context Protocol version this server was written for.
const PROTOCOL_VERSION = "2025-06-18";

const SERVER_INSTRUCTIONS =
  "HumanReadable checks that code is readable and consistent for humans. After writing or changing " +
  "code, call `humanreadable_fix` to apply the safe fixes, then `humanreadable_scan` and handle each " +
  "task it returns, then scan again until no task is left. In an old project with many issues, work in small batches: `humanreadable_next`, " +
  "correct, run the tests, `humanreadable_review`, then let the person decide.";

const PATH_ARGUMENT = { type: "string", description: "File or folder to check, relative to the working directory. Default: ." };

const TOOLS = [
  {
    name: "humanreadable_scan",
    description: "List the readability issues of a file or folder, each with an instruction on how to fix it.",
    inputSchema: { type: "object", properties: { path: PATH_ARGUMENT } },
  },
  {
    name: "humanreadable_fix",
    description: "Apply every safe automatic fix (redundant comments, local renames, flattening nested ifs). Behavior is kept identical.",
    inputSchema: {
      type: "object",
      properties: { path: PATH_ARGUMENT, dryRun: { type: "boolean", description: "Only list the fixes, do not write files." } },
    },
  },
  {
    name: "humanreadable_clean",
    description:
      "List unused files, unused functions, copied code and unreferenced data files, each marked safe, probable or check. " +
      "With apply: true, removes only the safe planItems, in one git commit (refused if the repository has uncommitted changes).",
    inputSchema: {
      type: "object",
      properties: { path: PATH_ARGUMENT, apply: { type: "boolean", description: "Remove the safe planItems. Ask the user first." } },
    },
  },
  {
    name: "humanreadable_report",
    description: "Readability score out of 100 for a project, and the files that need attention first.",
    inputSchema: { type: "object", properties: { path: PATH_ARGUMENT } },
  },
  {
    name: "humanreadable_next",
    description: "The next small batch of corrections, the most useful first, with how to make them without breaking anything. For projects with too many issues to fix at once.",
    inputSchema: { type: "object", properties: { path: PATH_ARGUMENT, count: { type: "number", description: "How many corrections. Default: 10" } } },
  },
  {
    name: "humanreadable_review",
    description:
      "Review the last changes before they are accepted: texts, numbers, calls and comparisons that changed, names gone but still used, new issues, and the files to read first. " +
      "It does not run the tests: run them yourself.",
    inputSchema: {
      type: "object",
      properties: { path: PATH_ARGUMENT, since: { type: "string", description: "Branch, tag or commit to compare with. Default: what is not committed yet, or else the last commit." } },
    },
  },
  {
    name: "humanreadable_guide",
    description: "How to read a project: where programs start, which files the rest relies on, and what each folder is for. Call it first in an unknown project.",
    inputSchema: { type: "object", properties: { path: PATH_ARGUMENT } },
  },
];

type ToolArguments = { path?: string; count?: number; since?: string; dryRun?: boolean; apply?: boolean };

async function callTool(name: string, args: ToolArguments): Promise<unknown> {
  const target = args.path ?? ".";
  if (name === "humanreadable_scan") {
    const project = await loadProject(target, {});
    const report = await analyzeProject(project.files, project.options);
    return agentReport(report.files.flatMap((file) => toAgentTasks(displayPath(file.fileName), file.issues)));
  }
  if (name === "humanreadable_fix") {
    const changes = await applySafeFixes(target, {}, args.dryRun ?? false);
    return changes.map((change) => ({ file: displayPath(change.fileName), applied: change.applied }));
  }
  if (name === "humanreadable_clean") {
    const root = path.resolve(target);
    const { plan, project } = await cleanupPlanFor(root);
    const planItems = plan.map(({ removal: _removal, fileName, ...item }) => ({ file: displayPath(fileName), ...item }));
    return args.apply ? { plan: planItems, applied: await applySafeCleanup(root, plan, project.files) } : { plan: planItems };
  }
  if (name === "humanreadable_report") {
    const project = await loadProject(target, {});
    const report = await analyzeProject(project.files, project.options);
    const files = report.files
      .filter((file) => file.issues.length > 0)
      .sort((first, second) => first.score - second.score)
      .map((file) => ({ file: displayPath(file.fileName), score: file.score, issues: file.issues.length }));
    return { score: report.score, issues: report.issueTotal, files };
  }
  if (name === "humanreadable_next") {
    return nextBatch(target, args.count);
  }
  if (name === "humanreadable_review") {
    return reviewText(await loadProject(target, {}), path.resolve(target), { since: args.since });
  }
  if (name === "humanreadable_guide") {
    const root = path.resolve(target);
    return guideMarkdown(await buildGuide(root, (await loadProject(root, {})).files));
  }
  throw new MethodNotFound(`Unknown tool: ${name}`);
}

/**
 * A Model Context Protocol server: Claude Code, Codex, Gemini CLI or Copilot can call HumanReadable
 * while they write code (`humanreadable mcp`), to check their own work and fix it.
 */
export function startMcpServer(incoming: Readable, outgoing: Writable, version: string): RpcConnection {
  return new RpcConnection(incoming, outgoing, "lines", async (method, params) => {
    const request = (params ?? {}) as { protocolVersion?: string; name?: string; arguments?: ToolArguments };
    switch (method) {
      case "initialize":
        return {
          protocolVersion: request.protocolVersion ?? PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "humanreadable", version },
          instructions: SERVER_INSTRUCTIONS,
        };
      case "notifications/initialized":
        return undefined;
      case "ping":
        return {};
      case "tools/list":
        return { tools: TOOLS };
      case "tools/call":
        try {
          const content = await callTool(request.name ?? "", request.arguments ?? {});
          return { content: [{ type: "text", text: typeof content === "string" ? content : JSON.stringify(content, null, 2) }] };
        } catch (error) {
          if (error instanceof MethodNotFound) {
            throw error;
          }
          return { content: [{ type: "text", text: (error as Error).message }], isError: true };
        }
      default:
        throw new MethodNotFound(`Unknown method: ${method}`);
    }
  });
}
