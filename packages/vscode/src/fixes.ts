import * as vscode from "vscode";
import type { Fix, Issue } from "@humanreadable/core";

export const FIX_ALL_KIND = vscode.CodeActionKind.SourceFixAll.append("humanreadable");

function toWorkspaceEdit(uri: vscode.Uri, fix: Fix): vscode.WorkspaceEdit {
  const edit = new vscode.WorkspaceEdit();
  for (const change of fix.edits) {
    const range = new vscode.Range(change.start.row, change.start.column, change.end.row, change.end.column);
    edit.replace(uri, range, change.newText);
  }
  return edit;
}

function issueRange(issue: Issue): vscode.Range {
  return new vscode.Range(issue.start.row, issue.start.column, issue.end.row, issue.end.column);
}

/**
 * The light bulb: offers the fix of each HumanReadable issue under the cursor, plus a
 * "fix all safe issues" action that also runs on save when the user turns it on.
 */
export class HumanReadableCodeActions implements vscode.CodeActionProvider {
  static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix, vscode.CodeActionKind.RefactorExtract, FIX_ALL_KIND];

  constructor(private readonly issuesOf: (document: vscode.TextDocument) => readonly Issue[]) {}

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range | vscode.Selection,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    const issues = this.issuesOf(document);
    const actions: vscode.CodeAction[] = [];
    for (const issue of issues) {
      if (!issue.fix || !issueRange(issue).intersection(range)) {
        continue;
      }
      const action = new vscode.CodeAction(`HumanReadable: ${issue.fix.title}`, vscode.CodeActionKind.QuickFix);
      action.edit = toWorkspaceEdit(document.uri, issue.fix);
      action.isPreferred = issue.fix.safety === "safe";
      action.diagnostics = context.diagnostics.filter((diagnostic) => diagnostic.code === issue.ruleId);
      actions.push(action);
    }
    for (const issue of issues.filter((found) => found.ruleId === "HR004" && issueRange(found).intersection(range))) {
      const extract = new vscode.CodeAction("HumanReadable: put this number in a named constant…", vscode.CodeActionKind.RefactorExtract);
      extract.command = { title: extract.title, command: "humanreadable.extractConstant", arguments: [document.uri, issue.start.row] };
      actions.push(extract);
    }
    if (issues.some((issue) => issue.fix?.safety === "safe")) {
      const fixAll = new vscode.CodeAction("HumanReadable: fix all safe issues in this file", FIX_ALL_KIND);
      fixAll.command = { title: fixAll.title, command: "humanreadable.fixFile", arguments: [document.uri] };
      actions.push(fixAll);
    }
    return actions;
  }
}
