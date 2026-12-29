import * as vscode from "vscode";
import {
  analyzeSource,
  CONSTANT_NAME,
  extractConstant,
  extractPartial,
  findConfig,
  findRepeatedMarkup,
  languageFromFileName,
  isIgnored,
  PARTIAL_NAME,
  type AnalyzeOptions,
  type Issue,
  type TextEdit,
} from "@humanreadable/core";
import { translate } from "./language";
import { loadWorkspaceFiles } from "./report";

// Changes made from a name the user typed are shown in VS Code's refactoring preview first.
const PREVIEW = { needsConfirmation: true, label: "HumanReadable" };

function toRange(edit: TextEdit): vscode.Range {
  return new vscode.Range(edit.start.row, edit.start.column, edit.end.row, edit.end.column);
}

/** Applies a change to several files, unless one of them is protected by the settings of the project. */
async function applyUnlessProtected(edit: vscode.WorkspaceEdit): Promise<void> {
  for (const [uri] of edit.entries()) {
    const loaded = await findConfig(uri.fsPath);
    if (loaded && isIgnored(uri.fsPath, loaded.directory, loaded.config.protected ?? [])) {
      void vscode.window.showWarningMessage(`HumanReadable: ${translate("nothing was changed: {file} is protected in .humanreadable.json.", { file: vscode.workspace.asRelativePath(uri) })}`);
      return;
    }
  }
  await vscode.workspace.applyEdit(edit);
}

/** Puts a magic number (HR004) in a constant named by the user, everywhere it appears in the file. */
export async function extractConstantCommand(uri: vscode.Uri, row: number, options: AnalyzeOptions): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri);
  const language = languageFromFileName(document.fileName);
  if (!language) {
    return;
  }
  const numbers = (await analyzeSource(document.getText(), language, options)).filter((issue) => issue.ruleId === "HR004");
  const picked = numbers.find((issue) => issue.start.row === row);
  if (!picked) {
    return;
  }
  const name = await vscode.window.showInputBox({
    title: translate("Name for {number}", { number: document.getText(new vscode.Range(picked.start.row, picked.start.column, picked.end.row, picked.end.column)) }),
    prompt: translate("Say what the number stands for, in UPPER_CASE, e.g. VAT_RATE or MAX_RETRIES"),
    validateInput: (text) => (CONSTANT_NAME.test(text) ? undefined : translate("Use UPPER_CASE letters, digits and underscores, e.g. VAT_RATE")),
  });
  const fix = name ? await extractConstant(document.getText(), language, picked, name, numbers) : undefined;
  if (!fix) {
    return;
  }
  const edit = new vscode.WorkspaceEdit();
  fix.edits.forEach((change) => edit.replace(uri, toRange(change), change.newText, PREVIEW));
  await vscode.workspace.applyEdit(edit);
}

/** Moves the HTML block under the cursor, repeated in other views, into a partial named by the user. */
export async function extractPartialCommand(options: AnalyzeOptions): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  const folder = editor ? vscode.workspace.getWorkspaceFolder(editor.document.uri) : undefined;
  if (!editor || !folder || languageFromFileName(editor.document.fileName)?.template !== "erb") {
    void vscode.window.showInformationMessage(`HumanReadable: ${translate("open an ERB view and put the cursor in a repeated block.")}`);
    return;
  }
  const { files } = await loadWorkspaceFiles(folder, options);
  const views = files.filter((file) => file.language.template === "erb");
  const line = editor.selection.active.line;
  const group = findRepeatedMarkup(views).find((copies) =>
    copies.some((copy) => copy.fileName === editor.document.fileName && copy.firstRow <= line && line <= copy.lastRow),
  );
  if (!group) {
    void vscode.window.showInformationMessage(`HumanReadable: ${translate("this block is not repeated in other views.")}`);
    return;
  }
  const name = await vscode.window.showInputBox({
    title: translate("Partial for a repeated block (copies: {count})", { count: group.length }),
    prompt: translate("Name of the partial, in snake_case, e.g. product_card"),
    validateInput: (text) => (PARTIAL_NAME.test(text) ? undefined : translate("Use lowercase letters, digits and underscores, e.g. product_card")),
  });
  const extraction = name ? extractPartial(group, name, new Map(views.map((view) => [view.fileName, view.source]))) : undefined;
  if (!extraction) {
    return;
  }
  const edit = new vscode.WorkspaceEdit();
  const partialUri = vscode.Uri.file(extraction.partialFile);
  edit.createFile(partialUri, { ignoreIfExists: false }, PREVIEW);
  edit.insert(partialUri, new vscode.Position(0, 0), extraction.partialSource, PREVIEW);
  for (const [fileName, changes] of extraction.editsByFile) {
    changes.forEach((change) => edit.replace(vscode.Uri.file(fileName), toRange(change), change.newText, PREVIEW));
  }
  await applyUnlessProtected(edit);
}

/**
 * Renames every name of the file written in the wrong style (HR101) through the language's own
 * rename support, so uses in other files are updated too. Everything is shown in the preview first.
 */
export async function harmonizeNamesCommand(issues: readonly Issue[], document: vscode.TextDocument): Promise<void> {
  const styleIssues = issues.filter((issue) => issue.ruleId === "HR101");
  const combined = new vscode.WorkspaceEdit();
  let renamed = 0;
  for (const issue of styleIssues) {
    const position = new vscode.Position(issue.start.row, issue.start.column);
    const newName = /write it "([^"]+)"/.exec(issue.message)?.[1];
    const rename = newName
      ? await vscode.commands.executeCommand<vscode.WorkspaceEdit | undefined>("vscode.executeDocumentRenameProvider", document.uri, position, newName)
      : undefined;
    if (!rename) {
      continue;
    }
    renamed += 1;
    for (const [uri, changes] of rename.entries()) {
      changes.forEach((change) => combined.replace(uri, change.range, change.newText, PREVIEW));
    }
  }
  if (renamed === 0) {
    const reason = styleIssues.length === 0 ? translate("every name already follows the style") : translate("the language extension could not rename these names");
    void vscode.window.showInformationMessage(`HumanReadable: ${translate("nothing to rename: {reason}.", { reason })}`);
    return;
  }
  await applyUnlessProtected(combined);
}
