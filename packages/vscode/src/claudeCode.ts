// Hands issues over to Claude Code: the session starts on its own, without copying or pasting anything.
import { existsSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";

const CLAUDE_EXTENSION_ID = "anthropic.claude-code";
// Opens a new conversation with a message already written. Claude Code never sends such a message by itself.
const OPEN_WITH_PROMPT_COMMAND = "claude-vscode.sidebar.open";
// Windows refuses command lines longer than about 32,000 characters.
export const MAX_PROMPT_CHARACTERS = 24_000;

/** "started": Claude is already working. "prefilled": the user still has to press Enter. */
export type Handover = "started" | "prefilled";

/** The `claude` program, when it is installed: in the PATH, or where its own installer puts it. */
function findClaudeProgram(): string | undefined {
  // Only the real program: Windows cannot safely pass a long text to a `.cmd` script.
  const programName = process.platform === "win32" ? "claude.exe" : "claude";
  const folders = [...(process.env.PATH ?? "").split(path.delimiter), path.join(os.homedir(), ".local", "bin")];
  return folders.filter(Boolean).map((folder) => path.join(folder, programName)).find(existsSync);
}

/** True when the user asked for the chat panel in the settings, even if it means pressing Enter. */
function prefersChatPanel(): boolean {
  return vscode.workspace.getConfiguration("humanreadable").get<string>("claudeCode", "terminal") === "panel";
}

/** How a handover would go on this computer, or undefined when Claude Code is not installed. */
export function claudeHandover(): Handover | undefined {
  const hasExtension = vscode.extensions.getExtension(CLAUDE_EXTENSION_ID) !== undefined;
  if (findClaudeProgram() && !(hasExtension && prefersChatPanel())) {
    return "started";
  }
  return hasExtension ? "prefilled" : undefined;
}

/** A large tab next to the code: at the bottom of the window, the terminal is often too small to be noticed. */
function besideTheCode(): vscode.TerminalEditorLocationOptions {
  const isSplit = vscode.window.tabGroups.all.length > 1;
  return { viewColumn: isSplit ? vscode.ViewColumn.Two : vscode.ViewColumn.Beside, preserveFocus: true };
}

export interface HandoverResult {
  handover: Handover;
  /** Where Claude works, when it started in a terminal. */
  terminal?: vscode.Terminal;
}

/** Gives the instructions to Claude Code. It keeps the user's own permission settings. */
export async function giveToClaude(prompt: string, folder: vscode.Uri | undefined): Promise<HandoverResult | undefined> {
  const handover = claudeHandover();
  const program = findClaudeProgram();
  if (handover === "started" && program) {
    // The program is started directly, not through a shell: names from the code can never run as commands.
    const terminal = vscode.window.createTerminal({
      name: "Claude: readability",
      shellPath: program,
      shellArgs: [prompt],
      cwd: folder,
      location: besideTheCode(),
    });
    terminal.show(true);
    return { handover, terminal };
  }
  if (handover === "prefilled") {
    await vscode.commands.executeCommand(OPEN_WITH_PROMPT_COMMAND, { prompt });
  }
  return handover && { handover };
}
