// Connects the AI agents of a project: they read the diagnosis, and check each of their changes by themselves.
import { existsSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import {
  addHooks,
  AGENT_FILES,
  AGENT_NAMES,
  areAgentsConnected,
  connectAgents,
  disconnectAgents,
  hookedAgents,
  hookFile,
  removeHooks,
  writeAgentPrograms,
  type AgentName,
} from "@humanreadable/core";

const LABELS: Record<AgentName, string> = { claude: "Claude Code", codex: "Codex", copilot: "Copilot", gemini: "Gemini" };
// Each agent keeps its own folder in the user's home once it has been used.
const HOME_FOLDERS: Record<AgentName, string> = { claude: ".claude", codex: ".codex", copilot: ".copilot", gemini: ".gemini" };
const COPILOT_EXTENSIONS = ["github.copilot", "github.copilot-chat"];

export interface AgentConnection {
  /** Whether the agents are told where the diagnosis is. */
  connected: boolean;
  /** Names of the agents that check each of their changes. */
  checkedBy: string[];
}

function isInstalled(agent: AgentName): boolean {
  const hasExtension = agent === "copilot" && COPILOT_EXTENSIONS.some((id) => vscode.extensions.getExtension(id) !== undefined);
  return hasExtension || existsSync(path.join(os.homedir(), HOME_FOLDERS[agent]));
}

/** The checks run with Node.js. Without it, agents still read the diagnosis. */
function hasNode(): boolean {
  const name = process.platform === "win32" ? "node.exe" : "node";
  return (process.env.PATH ?? "").split(path.delimiter).some((folder) => folder !== "" && existsSync(path.join(folder, name)));
}

/** The program that checks a change, shipped with the extension. */
function enginePath(): string {
  return path.join(__dirname, "agentCheck.js");
}

/** How the agents of this project are connected. Also points their checks to this version of the extension. */
export async function readConnection(root: string): Promise<AgentConnection> {
  const hooked = await hookedAgents(root);
  const connected = await areAgentsConnected(root);
  if (connected || hooked.length > 0) {
    await writeAgentPrograms(root, enginePath());
  }
  return { connected, checkedBy: hooked.map((agent) => LABELS[agent]) };
}

/** Asks first: this adds files to the project, and commands that agents run by themselves. */
export async function connectWithConsent(root: string): Promise<boolean> {
  const agents = hasNode() ? AGENT_NAMES.filter(isInstalled) : [];
  const checks = agents.length > 0
    ? `\n\nAfter each change, ${agents.map((agent) => LABELS[agent]).join(", ")} will also run HumanReadable on the changed file, and hear only about the issues this change added (settings in ${agents.map(hookFile).join(", ")}).`
    : "";
  const detail = `A short note goes in ${AGENT_FILES.join(", ")}, and the diagnosis in .humanreadable/ (hidden from git).${checks}\n\n"Disconnect" removes all of it.`;
  if ((await vscode.window.showInformationMessage("Connect the AI agents of this project?", { modal: true, detail }, "Connect")) !== "Connect") {
    return false;
  }
  await connectAgents(root);
  await writeAgentPrograms(root, enginePath());
  const refused = await addHooks(root, agents);
  if (refused.length > 0) {
    void vscode.window.showWarningMessage(`HumanReadable could not read ${refused.map(hookFile).join(", ")}, and left it as it is. The agent still reads the diagnosis.`);
  }
  return true;
}

export async function disconnect(root: string): Promise<void> {
  await disconnectAgents(root);
  await removeHooks(root);
}
