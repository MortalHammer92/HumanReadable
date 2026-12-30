// Notices everything that can change the results: files, settings, commits, and what happened while VS Code was in the background.
import * as vscode from "vscode";
import { CONFIG_FILE_NAME } from "@humanreadable/core";
import { listWorkspaceFiles, supportedFilesPattern } from "./report";

// Changes that never stop, like a program that writes all the time, must not postpone the work forever.
const MAX_WAIT_MS = 5000;
// What git writes when a commit is made or undone, or when another branch is opened.
const GIT_CHANGES = "{HEAD,logs/HEAD}";

/** Where git writes, in the open folder. */
function gitChangesPattern(): vscode.RelativePattern[] {
  const folder = vscode.workspace.workspaceFolders?.[0];
  return folder ? [new vscode.RelativePattern(vscode.Uri.joinPath(folder.uri, ".git"), GIT_CHANGES)] : [];
}

/** The files that can change the results, for the check of the disk. */
export async function listWatchedFiles(): Promise<string[]> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    return [];
  }
  const { fileNames } = await listWorkspaceFiles(folder, {});
  const others = [CONFIG_FILE_NAME, ".git/HEAD", ".git/logs/HEAD"].map((name) => vscode.Uri.joinPath(folder.uri, name).fsPath);
  return [...fileNames, ...others];
}

/** Calls `onChange` for each change on the disk, which agents write to directly, and `onReturn` when the user comes back to VS Code. */
export function watchProject(onChange: () => void, onReturn: () => void): vscode.Disposable[] {
  const patterns = [supportedFilesPattern(), `**/${CONFIG_FILE_NAME}`, ...gitChangesPattern()];
  const watchers = patterns.map((pattern) => vscode.workspace.createFileSystemWatcher(pattern));
  return [
    vscode.workspace.onDidSaveTextDocument(onChange),
    ...watchers.flatMap((watcher) => [watcher, watcher.onDidChange(onChange), watcher.onDidCreate(onChange), watcher.onDidDelete(onChange)]),
    vscode.window.onDidChangeWindowState(({ focused }) => {
      if (focused) {
        onReturn();
      }
    }),
  ];
}

/** Waits for a short calm before working, so that several quick changes start the work only once. */
export class CalmTimer {
  private timer?: ReturnType<typeof setTimeout>;
  /** When the first change that is not handled yet was made. */
  private waitingSince?: number;

  constructor(private readonly work: () => void) {}

  ask(calmMs: number): void {
    clearTimeout(this.timer);
    this.waitingSince ??= Date.now();
    const longest = Math.max(0, this.waitingSince + Math.max(MAX_WAIT_MS, calmMs) - Date.now());
    this.timer = setTimeout(() => {
      this.waitingSince = undefined;
      this.work();
    }, Math.min(calmMs, longest));
  }

  dispose(): void {
    clearTimeout(this.timer);
  }
}

/** Runs one piece of work at a time, and once more if it was asked for again meanwhile. */
export class Refresher {
  private running = false;
  private askedAgain = false;

  constructor(private readonly work: () => Promise<void>, private readonly onFailure: (message: string) => void) {}

  async run(): Promise<void> {
    if (this.running) {
      this.askedAgain = true;
      return;
    }
    this.running = true;
    try {
      await this.work();
    } catch (error) {
      this.onFailure(error instanceof Error ? error.message : String(error));
    }
    this.running = false;
    if (this.askedAgain) {
      this.askedAgain = false;
      await this.run();
    }
  }
}
