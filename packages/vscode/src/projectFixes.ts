// "Fix the project" and "Fix the changed files": the safe fixes, applied to many files at once.
import * as vscode from "vscode";
import { fixSource, languageFromFileName, type AnalyzeOptions } from "@humanreadable/core";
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
    void vscode.window.showWarningMessage("HumanReadable: save your files first, so the fixes do not mix with unsaved work.");
    return undefined;
  }
  const { fileNames, options, testCommand } = await listWorkspaceFiles(folder, userSettings);
  // This command comes from a file of the project: the user reads it before it runs.
  const tests = testCommand ? `\n\nThis command of the project runs before and after, and everything is put back if it fails:\n${testCommand}` : "";
  if (!(await isConfirmed("Apply every safe fix of the project?", `Everything goes into one git commit, which \`git revert\` undoes.${tests}`, "Fix in one git commit"))) {
    return undefined;
  }
  const applied = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: "HumanReadable: fixing the project…" },
    () => analyzer.fixProject(folder.uri.fsPath, fileNames, options, testCommand),
  );
  if (applied.refused) {
    void vscode.window.showWarningMessage(`HumanReadable changed nothing: ${applied.refused}.`);
    return undefined;
  }
  const fixTotal = applied.fixedFiles.reduce((sum, file) => sum + file.applied.length, 0);
  return `${fixTotal} safe fixes in ${applied.fixedFiles.length} files, in commit ${applied.commit}`;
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
  const limit = fileNames.length > reviewed.length ? ` These are the ${reviewed.length} with the lowest scores, out of ${fileNames.length}.` : "";
  if (!(await isConfirmed(`Apply the safe fixes to ${reviewed.length} changed files?`, `They stay unsaved so you can review them, and Ctrl+Z undoes each one.${limit}`, "Fix them"))) {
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
  return fixTotal > 0 ? `${fixTotal} safe fixes in ${edit.size} files. Review them, then save` : "No safe fix left in these files";
}
