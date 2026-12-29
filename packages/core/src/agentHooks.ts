// Asks AI agents to run HumanReadable by themselves: at the start of a session and after each change.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { DIAGNOSIS_FOLDER } from "./diagnosis";
import { removeOwnFile } from "./files";
import { setLocallyIgnored } from "./git";

export type AgentName = "claude" | "codex" | "copilot" | "gemini";

const CHECK_FILE = "check.cjs";
const RUN_FILE = "run.cjs";
const CHECK_PATH = `${DIAGNOSIS_FOLDER}/${CHECK_FILE}`;
const TIMEOUT_SECONDS = 30;
const MILLISECONDS = 1000;

/**
 * Runs the check of this project, or nothing at all when it is missing: another person who gets these
 * settings without HumanReadable must not see an error after each change. Quotes work in every shell.
 */
function scriptFrom(folder: string): string {
  return `try{require(${folder}'${CHECK_PATH}')}catch{}`;
}

function shellCommand(agent: AgentName): string {
  return `node -e "${scriptFrom("'./'+")}" ${agent}`;
}

type HookSettings = { hooks?: Record<string, unknown[]>; [setting: string]: unknown };

interface AgentSettings {
  file: string;
  /** Event of each hook, with what to add to its list. */
  entries(): Record<string, unknown>;
}

const SETTINGS: Record<AgentName, AgentSettings> = {
  claude: {
    file: ".claude/settings.local.json",
    entries: () => {
      // Started without a shell: no quoting problem on Windows. Claude Code can move to another folder meanwhile.
      const args = ["-e", scriptFrom("(process.env.CLAUDE_PROJECT_DIR||process.cwd())+'/'+"), "claude"];
      const handler = { type: "command", command: "node", args, timeout: TIMEOUT_SECONDS };
      return { SessionStart: { hooks: [handler] }, PostToolUse: { matcher: "Edit|Write|MultiEdit", hooks: [handler] } };
    },
  },
  codex: {
    file: ".codex/hooks.json",
    entries: () => {
      const handler = { type: "command", command: shellCommand("codex"), timeout: TIMEOUT_SECONDS };
      return { SessionStart: { hooks: [handler] }, PostToolUse: { matcher: "apply_patch|Edit|Write", hooks: [handler] } };
    },
  },
  copilot: {
    file: ".github/copilot/settings.local.json",
    entries: () => {
      const handler = { type: "command", command: shellCommand("copilot"), timeoutSec: TIMEOUT_SECONDS };
      return { SessionStart: handler, PostToolUse: handler };
    },
  },
  gemini: {
    file: ".gemini/settings.json",
    entries: () => {
      const handler = { type: "command", command: shellCommand("gemini"), name: "humanreadable", timeout: TIMEOUT_SECONDS * MILLISECONDS };
      return { SessionStart: { hooks: [handler] }, AfterTool: { matcher: "write_file|replace", hooks: [handler] } };
    },
  },
};

export const AGENT_NAMES = Object.keys(SETTINGS) as AgentName[];

export function hookFile(agent: AgentName): string {
  return SETTINGS[agent].file;
}

function isOurs(entry: unknown): boolean {
  return JSON.stringify(entry).includes(CHECK_PATH);
}

function withoutOurs(settings: HookSettings): HookSettings {
  const hooks = Object.entries(settings.hooks ?? {})
    .map(([event, registered]) => [event, Array.isArray(registered) ? registered.filter((entry) => !isOurs(entry)) : registered] as const)
    .filter(([, registered]) => !Array.isArray(registered) || registered.length > 0);
  const { hooks: _replaced, ...others } = settings;
  return hooks.length > 0 ? { ...others, hooks: Object.fromEntries(hooks) } : others;
}

/** The settings of an agent, `{}` when the file does not exist, or undefined when it cannot be read as JSON. */
async function readSettings(fileName: string): Promise<HookSettings | undefined> {
  const text = await fs.readFile(fileName, "utf8").catch(() => "{}");
  try {
    const parsed: unknown = JSON.parse(text.trim() === "" ? "{}" : text);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as HookSettings) : undefined;
  } catch {
    return undefined;
  }
}

async function writeSettings(fileName: string, settings: HookSettings): Promise<void> {
  await fs.mkdir(path.dirname(fileName), { recursive: true });
  await fs.writeFile(fileName, `${JSON.stringify(settings, null, 2)}\n`);
}

/**
 * Adds the hooks to the settings of each agent, next to the ones already there. Returns the agents
 * whose settings could not be read, and were left alone.
 */
export async function addHooks(root: string, agents: readonly AgentName[]): Promise<AgentName[]> {
  const refused: AgentName[] = [];
  for (const agent of agents) {
    const fileName = path.join(root, hookFile(agent));
    const existed = await fs.stat(fileName).then(() => true, () => false);
    const settings = await readSettings(fileName);
    if (!settings) {
      refused.push(agent);
      continue;
    }
    const cleaned = withoutOurs(settings);
    const hooks: Record<string, unknown[]> = { ...cleaned.hooks };
    for (const [event, entry] of Object.entries(SETTINGS[agent].entries())) {
      hooks[event] = [...(hooks[event] ?? []), entry];
    }
    await writeSettings(fileName, { ...cleaned, hooks });
    if (!existed) {
      // A file made for this computer only: it must not appear in the next commit.
      await setLocallyIgnored(root, hookFile(agent), true);
    }
  }
  return refused;
}

/** Takes the hooks out again. A settings file that held nothing else is deleted. */
export async function removeHooks(root: string): Promise<void> {
  for (const agent of AGENT_NAMES) {
    const fileName = path.join(root, hookFile(agent));
    const settings = await readSettings(fileName);
    if (!settings || !Object.values(settings.hooks ?? {}).flat().some(isOurs)) {
      continue;
    }
    const cleaned = withoutOurs(settings);
    if (Object.keys(cleaned).length > 0) {
      await writeSettings(fileName, cleaned);
      continue;
    }
    await removeOwnFile(root, hookFile(agent));
    await setLocallyIgnored(root, hookFile(agent), false);
  }
}

/** The agents that check their own changes in this project. */
export async function hookedAgents(root: string): Promise<AgentName[]> {
  const settings = await Promise.all(AGENT_NAMES.map((agent) => readSettings(path.join(root, hookFile(agent)))));
  return AGENT_NAMES.filter((_, position) => Object.values(settings[position]?.hooks ?? {}).flat().some(isOurs));
}

/**
 * Writes the small programs that agents start: one for the hooks, one to fix or check files on request.
 * They only say where HumanReadable is on this computer.
 */
export async function writeAgentPrograms(root: string, enginePath: string): Promise<void> {
  const folder = path.join(root, DIAGNOSIS_FOLDER);
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, ".gitignore"), "*\n");
  const program = (call: string): string =>
    `// Written by HumanReadable, and updated each time VS Code opens this project.\nconst root = require("node:path").dirname(__dirname);\nrequire(${JSON.stringify(enginePath)}).${call};\n`;
  await fs.writeFile(path.join(folder, CHECK_FILE), program("runAgentCheck(root)"));
  await fs.writeFile(path.join(folder, RUN_FILE), program("runCommand(root, process.argv.slice(2))"));
}
