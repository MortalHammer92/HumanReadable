import * as vscode from "vscode";
import {
  analyzeSource,
  DEFAULT_ALLOWED_NUMBERS,
  DEFAULT_MAX_FUNCTION_LINES,
  DEFAULT_MAX_NESTING_DEPTH,
  languageFromFileName,
  type AnalyzeOptions,
  type Issue,
} from "@humanreadable/core";

const DIAGNOSTIC_SOURCE = "HumanReadable";
// Waiting a little after each keystroke avoids re-analyzing the file on every letter typed.
const REFRESH_DELAY_MS = 500;

function toDiagnostic(issue: Issue): vscode.Diagnostic {
  const range = new vscode.Range(issue.start.row, issue.start.column, issue.end.row, issue.end.column);
  const severity =
    issue.severity === "warning" ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information;
  const diagnostic = new vscode.Diagnostic(range, issue.message, severity);
  diagnostic.source = DIAGNOSTIC_SOURCE;
  diagnostic.code = issue.ruleId;
  return diagnostic;
}

/** Reads the user's HumanReadable settings (File > Preferences > Settings). */
function readAnalyzeOptions(): AnalyzeOptions {
  const settings = vscode.workspace.getConfiguration("humanreadable");
  return {
    maxFunctionLines: settings.get<number>("maxFunctionLines", DEFAULT_MAX_FUNCTION_LINES),
    maxNestingDepth: settings.get<number>("maxNestingDepth", DEFAULT_MAX_NESTING_DEPTH),
    allowedNames: settings.get<string[]>("allowedNames", []),
    allowedNumbers: settings.get<number[]>("allowedNumbers", [...DEFAULT_ALLOWED_NUMBERS]),
  };
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function activate(context: vscode.ExtensionContext): void {
  const diagnostics = vscode.languages.createDiagnosticCollection("humanreadable");
  const pendingRefreshes = new Map<string, ReturnType<typeof setTimeout>>();

  async function refreshDocument(document: vscode.TextDocument): Promise<void> {
    const language = languageFromFileName(document.fileName);
    if (!language) {
      return;
    }
    const analyzedVersion = document.version;
    try {
      const issues = await analyzeSource(document.getText(), language, readAnalyzeOptions());
      // The user may have typed or closed the file during the analysis: never show outdated results.
      if (document.isClosed || document.version !== analyzedVersion) {
        return;
      }
      diagnostics.set(document.uri, issues.map(toDiagnostic));
    } catch (error) {
      console.error(`${DIAGNOSTIC_SOURCE} could not analyze ${document.fileName}`, error);
    }
  }

  function scheduleRefresh(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    clearTimeout(pendingRefreshes.get(key));
    pendingRefreshes.set(
      key,
      setTimeout(() => {
        pendingRefreshes.delete(key);
        void refreshDocument(document);
      }, REFRESH_DELAY_MS),
    );
  }

  async function analyzeActiveFile(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showInformationMessage("HumanReadable: open a file to analyze it.");
      return;
    }
    if (!languageFromFileName(editor.document.fileName)) {
      void vscode.window.showInformationMessage("HumanReadable does not support this file type yet.");
      return;
    }
    await refreshDocument(editor.document);
    const count = diagnostics.get(editor.document.uri)?.length ?? 0;
    const summary = count === 0 ? "no issues found." : `${plural(count, "issue")} found.`;
    void vscode.window.showInformationMessage(`HumanReadable: ${summary}`);
  }

  context.subscriptions.push(
    diagnostics,
    vscode.workspace.onDidOpenTextDocument((document) => void refreshDocument(document)),
    vscode.workspace.onDidChangeTextDocument((event) => scheduleRefresh(event.document)),
    vscode.workspace.onDidCloseTextDocument((document) => diagnostics.delete(document.uri)),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("humanreadable")) {
        vscode.workspace.textDocuments.forEach((document) => void refreshDocument(document));
      }
    }),
    vscode.commands.registerCommand("humanreadable.analyzeFile", analyzeActiveFile),
    { dispose: () => pendingRefreshes.forEach((timer) => clearTimeout(timer)) },
  );

  // Files already open when the extension starts are analyzed right away.
  vscode.workspace.textDocuments.forEach((document) => void refreshDocument(document));
}

export function deactivate(): void {
  // Nothing to clean up: everything is registered in context.subscriptions.
}
