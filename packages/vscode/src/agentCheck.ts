// Started by AI agents (see agentHooks.ts in the core): by their hooks after a change, or to fix and check files on request.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { BRIEF_FILE, checkEdit, DIAGNOSIS_FOLDER, runAgentCommand, useBundledWasm, type ToolReport } from "@humanreadable/core";

async function readInput(): Promise<string> {
  const parts: Buffer[] = [];
  for await (const part of process.stdin) {
    parts.push(part as Buffer);
  }
  return Buffer.concat(parts).toString("utf8");
}

function answer(eventName: string, additionalContext: string): string {
  const forEvent = { hookSpecificOutput: { hookEventName: eventName, additionalContext } };
  // Copilot reads the text at the top level. The other agents may refuse a field they do not know.
  return JSON.stringify(process.argv.includes("copilot") ? { additionalContext, ...forEvent } : forEvent);
}

/** Never fails: a problem here must not disturb the work of the agent. */
export async function runAgentCheck(root: string): Promise<void> {
  try {
    useBundledWasm(path.join(__dirname, "wasm"));
    const report = JSON.parse(await readInput()) as ToolReport;
    const eventName = report.hook_event_name ?? "PostToolUse";
    const isStart = /^sessionstart$/i.test(eventName);
    const brief = path.join(root, DIAGNOSIS_FOLDER, BRIEF_FILE);
    const text = isStart ? await fs.readFile(brief, "utf8").catch(() => undefined) : await checkEdit(report, root);
    if (text) {
      process.stdout.write(answer(eventName, text));
    }
  } catch (error) {
    process.stderr.write(`HumanReadable: ${error instanceof Error ? error.message : String(error)}\n`);
  }
}

/** `node .humanreadable/run.cjs fix cart.py`: prints what was done. Errors are shown, since the agent asked. */
export async function runCommand(root: string, args: string[]): Promise<void> {
  useBundledWasm(path.join(__dirname, "wasm"));
  console.log(await runAgentCommand(root, args));
}
