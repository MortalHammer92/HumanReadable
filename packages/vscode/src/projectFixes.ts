// "Fix the project" and "Fix the changed files": the safe fixes, applied to many files at once.
import * as vscode from "vscode";
import { fixSource, languageFromFileName, type AnalyzeOptions } from "@humanreadable/core";
import { translate, translateMessage } from "./language";
import type { ProjectAnalyzer } from "./projectAnalyzer";
import { listWorkspaceFiles } from "./report";

// Each fixed file stays open and unsaved for review: more of them at once would be unreadable.
const MAX_REVIEWED_FILES = 20;

/** Replaces the whole text of a document in an edit. */
export function replaceText(edit: vscode.WorkspaceEdit, document: vscode.TextDocument, text: string): void {
  const whole = new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length));
  edit.replace(document.uri, whole, text);
}

async function isConfirmed(question: string, detail: string, action: string): Promise<boolean> {
  return (await vscode.window.showWarningMessage(question, { modal: true, detail }, action)) === action;
}

/** Every safe fix of every file, in one git commit that `git revert` undoes. Gives back what was done, if anything. */
export async function fixProject(folder: vscode.WorkspaceFolder, analyzer: ProjectAnalyzer, userSettings: AnalyzeOptions): Promise<string | undefined> {
  if (vscode.workspace.textDocuments.some((document) => document.isDirty)) {
    void vscode.window.showWarningMessage(`HumanReadable: ${translate("Save your files first, so the changes do not mix with unsaved work.")}`);
    return undefined;
  }
  const { fileNames, options, testCommand } = await listWorkspaceFiles(folder, userSettings);
  // This command comes from a file of the project: the user reads it before it runs.
  const tests = testCommand ? `\n\n${translate("This command of the project runs before and after, and everything is put back if it fails:")}\n${testCommand}` : "";
  if (!(await isConfirmed(translate("Apply every safe fix of the project?"), `${translate("Everything goes into one git commit, which `git revert` undoes.")}${tests}`, translate("Fix in one git commit")))) {
    return undefined;
  }
  const applied = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `HumanReadable: ${translate("fixing the project…")}` },
    () => analyzer.fixProject(folder.uri.fsPath, fileNames, options, testCommand),
  );
  if (applied.refused) {
    void vscode.window.showWarningMessage(`HumanReadable: ${translate("nothing was changed: {reason}.", { reason: translateMessage(applied.refused) })}`);
    return undefined;
  }
  const fixTotal = applied.fixedFiles.reduce((sum, file) => sum + file.applied.length, 0);
  return translate("Fixes applied: {count} (files: {files}), in commit {commit}", { count: fixTotal, files: applied.fixedFiles.length, commit: applied.commit ?? "" });
}

/**
 * The safe fixes of the files changed since the last commit, which is where an AI agent just worked.
 * The files stay open and unsaved: the user reviews them, then saves or undoes each one.
 */
export async function fixChangedFiles(
  fileNames: readonly string[],
  optionsFor: (document: vscode.TextDocument) => Promise<AnalyzeOptions | undefined>,
): Promise<string | undefined> {
  const reviewed = fileNames.slice(0, MAX_REVIEWED_FILES);
  const limit = fileNames.length > reviewed.length ? ` ${translate("These are the {count} with the lowest scores, out of {total}.", { count: reviewed.length, total: fileNames.length })}` : "";
  if (!(await isConfirmed(translate("Apply the safe fixes to the changed files ({count})?", { count: reviewed.length }), `${translate("They stay unsaved so you can review them, and Ctrl+Z undoes each one.")}${limit}`, translate("Fix them")))) {
    return undefined;
  }
  const edit = new vscode.WorkspaceEdit();
  let fixTotal = 0;
  for (const fileName of reviewed) {
    const document = await vscode.workspace.openTextDocument(fileName);
    const language = languageFromFileName(fileName);
    const options = await optionsFor(document);
    const fixed = language && options ? await fixSource(document.getText(), language, options) : undefined;
    if (fixed && fixed.applied.length > 0) {
      replaceText(edit, document, fixed.source);
      fixTotal += fixed.applied.length;
    }
  }
  await vscode.workspace.applyEdit(edit);
  return fixTotal > 0 ? translate("Fixes applied: {count} (files: {files}). Review them, then save.", { count: fixTotal, files: edit.size }) : translate("No safe fix left in these files.");
}
