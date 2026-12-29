import * as path from "node:path";
import * as vscode from "vscode";
import {
  applySafeCleanup,
  configToAnalyzeOptions,
  findConfig,
  isIgnored,
  isProtected,
  planCleanup,
  readOtherFiles,
  testRunner,
  type CleanupItem,
  type SourceFile,
} from "@humanreadable/core";
import { loadWorkspaceFiles } from "./report";

const CONFIDENCE_TITLES = {
  safe: "SAFE TO REMOVE",
  probable: "PROBABLY UNUSED (check, then remove by hand)",
  check: "TO CHECK (HumanReadable cannot be sure)",
} as const;

function writePlan(channel: vscode.OutputChannel, root: string, plan: readonly CleanupItem[]): void {
  channel.clear();
  for (const confidence of ["safe", "probable", "check"] as const) {
    const inSection = plan.filter((item) => item.confidence === confidence);
    if (inSection.length > 0) {
      channel.appendLine(`${CONFIDENCE_TITLES[confidence]}: ${inSection.length}`);
      for (const item of inSection) {
        const where = `${path.relative(root, item.fileName)}${item.line ? `:${item.line}` : ""}`;
        channel.appendLine(`  ${where}  ${item.name ? `${item.kind} "${item.name}"` : item.kind}`);
        channel.appendLine(`      ${item.reason}`);
      }
      channel.appendLine("");
    }
  }
  if (plan.length === 0) {
    channel.appendLine("Nothing to clean: every file and function is used.");
  }
  channel.show(true);
}

export interface WorkspaceCleanupPlan {
  root: string;
  plan: CleanupItem[];
  sourceFiles: SourceFile[];
  testCommand?: string;
}

/** Finds the unused files and functions of a workspace folder, without changing anything. */
export async function computeCleanupPlan(folder: vscode.WorkspaceFolder): Promise<WorkspaceCleanupPlan> {
  const root = folder.uri.fsPath;
  const config = await findConfig(root);
  const { files, options } = await loadWorkspaceFiles(folder, config ? configToAnalyzeOptions(config) : {});
  const isSkipped = (fileName: string): boolean => Boolean(config && isIgnored(fileName, config.directory, config.config.ignore ?? []));
  const otherFiles = await readOtherFiles(root, isSkipped);
  return { root, testCommand: config?.config.testCommand, plan: await planCleanup({ root, sourceFiles: files, otherFiles, isProtected: (fileName) => isProtected(fileName, options) }), sourceFiles: files };
}

/** Shows the cleanup plan of the workspace and, after confirmation, removes the safe part in one git commit. */
export async function cleanProject(channel: vscode.OutputChannel): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    void vscode.window.showInformationMessage("HumanReadable: open a folder to clean it.");
    return;
  }
  const { root, plan, sourceFiles, testCommand } = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: "HumanReadable: looking for unused code…" },
    () => computeCleanupPlan(folder),
  );
  writePlan(channel, root, plan);
  const safeCount = plan.filter((item) => item.confidence === "safe").length;
  if (safeCount === 0) {
    return;
  }
  const apply = "Remove them in one git commit";
  const choice = await vscode.window.showWarningMessage(
    `HumanReadable found ${safeCount} safe item(s) to remove (see the Output panel). Remove them now? The commit can be undone with git revert.`,
    { modal: true, detail: testCommand && `This command of the project runs before and after, and everything is put back if it fails:\n${testCommand}` },
    apply,
  );
  if (choice !== apply) {
    return;
  }
  const applied = await applySafeCleanup(root, plan, sourceFiles, testCommand ? testRunner(root, testCommand) : undefined);
  const message = applied.refused ? `nothing was changed: ${applied.refused}.` : `removed in commit ${applied.commit} (undo: git revert ${applied.commit}).`;
  void vscode.window.showInformationMessage(`HumanReadable: ${message}`);
}
