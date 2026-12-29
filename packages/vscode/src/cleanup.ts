// The cleanup, after the user checked what to remove in the panel.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { applySafeCleanup, chosenItems, findConfig, languageFromFileName, testRunner, type CleanupItem, type SourceFile } from "@humanreadable/core";
import { translate, translateMessage } from "./language";
import type { ProjectAnalyzer } from "./projectAnalyzer";
import { listWorkspaceFiles } from "./report";

// Enough to recognize the choice; the panel has the whole list.
const LISTED_ITEMS = 12;

/** The current text of the files where functions are removed. */
async function readChangedFiles(unused: readonly CleanupItem[]): Promise<SourceFile[]> {
  const fileNames = [...new Set(unused.filter((item) => item.kind === "function").map((item) => item.fileName))];
  const files = fileNames.map(async (fileName) => {
    const language = languageFromFileName(fileName);
    return language ? [{ fileName, language, source: await fs.readFile(fileName, "utf8") }] : [];
  });
  return (await Promise.all(files)).flat();
}

async function isConfirmed(root: string, unused: readonly CleanupItem[], testCommand: string | undefined): Promise<boolean> {
  const names = unused.slice(0, LISTED_ITEMS).map((item) => (item.name ? `${item.name} (${path.relative(root, item.fileName)})` : path.relative(root, item.fileName)));
  const left = unused.length - names.length;
  const tests = testCommand
    ? `${translate("This command of the project runs before and after, and everything is put back if it fails:")}\n${testCommand}`
    : translate("The tests of this project will not run: add \"testCommand\" to .humanreadable.json to check that nothing breaks.");
  const detail = [names.join("\n") + (left > 0 ? `\n${translate("And {count} more.", { count: left })}` : ""), translate("Everything goes into one git commit, which `git revert` undoes."), tests].join("\n\n");
  const action = translate("Remove in one git commit");
  return (await vscode.window.showWarningMessage(translate("Remove what is checked: {count}", { count: unused.length }), { modal: true, detail }, action)) === action;
}

/** Removes what the user checked, in one git commit. Gives back what was done, if anything. */
export async function removeChecked(folder: vscode.WorkspaceFolder, analyzer: ProjectAnalyzer, keys: readonly string[]): Promise<string | undefined> {
  if (vscode.workspace.textDocuments.some((document) => document.isDirty)) {
    void vscode.window.showWarningMessage(`HumanReadable: ${translate("Save your files first, so the changes do not mix with unsaved work.")}`);
    return undefined;
  }
  const root = folder.uri.fsPath;
  const inProgress = <Result>(title: string, work: () => Promise<Result>): Thenable<Result> =>
    vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `HumanReadable: ${title}` }, work);
  // The files may have changed since the list was drawn: only what is still unused is removed.
  const { items, sources } = await inProgress(translate("checking the list again…"), async () => {
    const { fileNames } = await listWorkspaceFiles(folder, {});
    const found = chosenItems(root, await analyzer.planCleanup(root, fileNames), keys);
    return { items: found, sources: await readChangedFiles(found) };
  });
  const testCommand = (await findConfig(root))?.config.testCommand;
  if (items.length === 0 || !(await isConfirmed(root, items, testCommand))) {
    return undefined;
  }
  const applied = await inProgress(translate("removing unused code…"), () => applySafeCleanup(root, items, sources, testCommand ? testRunner(root, testCommand) : undefined));
  if (applied.refused) {
    void vscode.window.showWarningMessage(`HumanReadable: ${translate("nothing was changed: {reason}.", { reason: translateMessage(applied.refused) })}`);
    return undefined;
  }
  return translate("Removed: {count}, in commit {commit}. To undo: git revert {commit}", { count: items.length, commit: applied.commit ?? "" });
}
