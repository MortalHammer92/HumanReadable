// Connects the AI agents of a project: they read the diagnosis, and check each of their changes by themselves.
import { existsSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import {
  addHooks,
  AGENT_NAMES,
  areAgentsConnected,
  connectAgents,
  disconnectAgents,
  hookedAgents,
  hookFile,
  noteFiles,
  removeHooks,
  writeAgentPrograms,
  type AgentName,
} from "@humanreadable/core";
import { translate } from "./language";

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
  const installed = AGENT_NAMES.filter(isInstalled);
  const agents = hasNode() ? installed : [];
  const notes = noteFiles(installed);
  const checks = agents.length > 0
    ? `\n\n${translate("After each change, these AIs will also run HumanReadable on the changed file, and hear only about the issues this change added: {names} (settings in {files}).", { names: agents.map((agent) => LABELS[agent]).join(", "), files: agents.map(hookFile).join(", ") })}`
    : "";
  const noteText = notes.length > 0 ? ` ${translate("A short note tells your AI about it, in {files}.", { files: notes.join(", ") })}` : "";
  const detail = `${translate("The diagnosis goes in .humanreadable/.")}${noteText}${checks}\n\n${translate("Your own instructions (AGENTS.md, CLAUDE.md, GEMINI.md) are not changed, and the new files are hidden from git. \"Disconnect\" removes all of it.")}`;
  const connect = translate("Connect");
  if ((await vscode.window.showInformationMessage(translate("Connect the AI agents of this project?"), { modal: true, detail }, connect)) !== connect) {
    return false;
  }
  await connectAgents(root, installed);
  await writeAgentPrograms(root, enginePath());
  const refused = await addHooks(root, agents);
  if (refused.length > 0) {
    void vscode.window.showWarningMessage(translate("HumanReadable could not read {files}, and left it as it is. The agent still reads the diagnosis.", { files: refused.map(hookFile).join(", ") }));
  }
  return true;
}

export async function disconnect(root: string): Promise<void> {
  // The hooks first: they start a program of the folder that goes away with the rest.
  await removeHooks(root);
  await disconnectAgents(root);
}
