import * as path from "node:path";
import * as vscode from "vscode";
import {
  analyzeSource,
  CONFIG_FILE_NAME,
  ConfigError,
  configToAnalyzeOptions,
  findConfig,
  isIgnored,
  mergeAnalyzeOptions,
  type LoadedConfig,
  DEFAULT_ALLOWED_NUMBERS,
  DEFAULT_MAX_FUNCTION_LINES,
  DEFAULT_MAX_NESTING_DEPTH,
  fileScore,
  languageFromFileName,
  type AnalyzeOptions,
  type Issue,
} from "@humanreadable/core";
import { showProjectReport } from "./report";

const DIAGNOSTIC_SOURCE = "HumanReadable";
// Waiting a little after each keystroke avoids re-analyzing the file on every letter typed.
const REFRESH_DELAY_MS = 500;
// Position of the score in the status bar: a high value keeps it near the other language items.
const STATUS_BAR_PRIORITY = 100;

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
function readUserSettings(): AnalyzeOptions {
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

/** Finds the .humanreadable.json that applies to each folder, reading each file only once. */
class ProjectConfigs {
  private readonly byFolder = new Map<string, Promise<LoadedConfig | undefined>>();
  private readonly reportedErrors = new Set<string>();

  async forFile(fileName: string): Promise<LoadedConfig | undefined> {
    const folder = path.dirname(fileName);
    let loading = this.byFolder.get(folder);
    if (!loading) {
      loading = findConfig(folder);
      this.byFolder.set(folder, loading);
    }
    try {
      return await loading;
    } catch (error) {
      this.reportOnce(error);
      return undefined;
    }
  }

  /** Forgets every file read, after a config file was created, changed or deleted. */
  clear(): void {
    this.byFolder.clear();
    this.reportedErrors.clear();
  }

  private reportOnce(error: unknown): void {
    const message = error instanceof ConfigError ? error.message : String(error);
    if (!this.reportedErrors.has(message)) {
      this.reportedErrors.add(message);
      void vscode.window.showWarningMessage(`HumanReadable: ${message}`);
    }
  }
}

/** Keeps the underlines of every open file in step with its content. */
class DiagnosticsController implements vscode.Disposable {
  private readonly diagnostics = vscode.languages.createDiagnosticCollection("humanreadable");
  private readonly pendingRefreshes = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly scores = new Map<string, number>();
  private readonly statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, STATUS_BAR_PRIORITY);

  constructor(private readonly configs: ProjectConfigs) {}

  async refresh(document: vscode.TextDocument): Promise<void> {
    const language = languageFromFileName(document.fileName);
    if (!language) {
      return;
    }
    const analyzedVersion = document.version;
    try {
      const loaded = await this.configs.forFile(document.fileName);
      if (loaded && isIgnored(document.fileName, loaded.directory, loaded.config.ignore ?? [])) {
        this.diagnostics.delete(document.uri);
        return;
      }
      // The project's .humanreadable.json is shared with the team, so it wins over personal settings.
      const options = mergeAnalyzeOptions(
        readUserSettings(),
        loaded ? configToAnalyzeOptions(loaded.config) : {},
        { fileName: document.fileName },
      );
      const issues = await analyzeSource(document.getText(), language, options);
      // The user may have typed or closed the file during the analysis: never show outdated results.
      if (document.isClosed || document.version !== analyzedVersion) {
        return;
      }
      this.diagnostics.set(document.uri, issues.map(toDiagnostic));
      this.scores.set(document.uri.toString(), fileScore(issues, document.lineCount));
      this.showScore(vscode.window.activeTextEditor?.document);
    } catch (error) {
      console.error(`${DIAGNOSTIC_SOURCE} could not analyze ${document.fileName}`, error);
    }
  }

  scheduleRefresh(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    clearTimeout(this.pendingRefreshes.get(key));
    const timer = setTimeout(() => {
      this.pendingRefreshes.delete(key);
      void this.refresh(document);
    }, REFRESH_DELAY_MS);
    this.pendingRefreshes.set(key, timer);
  }

  refreshAllOpenDocuments(): void {
    vscode.workspace.textDocuments.forEach((document) => void this.refresh(document));
  }

  forget(document: vscode.TextDocument): void {
    this.diagnostics.delete(document.uri);
    this.scores.delete(document.uri.toString());
  }

  /** Shows the readability score of the active file in the status bar, or hides it. */
  showScore(document: vscode.TextDocument | undefined): void {
    const score = document ? this.scores.get(document.uri.toString()) : undefined;
    if (score === undefined) {
      this.statusBar.hide();
      return;
    }
    this.statusBar.text = `$(eye) ${score}/100`;
    this.statusBar.tooltip = "HumanReadable score of this file. Click for the project report.";
    this.statusBar.command = "humanreadable.showReport";
    this.statusBar.show();
  }

  issueCount(document: vscode.TextDocument): number {
    return this.diagnostics.get(document.uri)?.length ?? 0;
  }

  dispose(): void {
    this.pendingRefreshes.forEach((timer) => clearTimeout(timer));
    this.diagnostics.dispose();
    this.statusBar.dispose();
  }
}

async function analyzeActiveFile(controller: DiagnosticsController): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showInformationMessage("HumanReadable: open a file to analyze it.");
    return;
  }
  if (!languageFromFileName(editor.document.fileName)) {
    void vscode.window.showInformationMessage("HumanReadable does not support this file type yet.");
    return;
  }
  await controller.refresh(editor.document);
  const count = controller.issueCount(editor.document);
  const summary = count === 0 ? "no issues found." : `${plural(count, "issue")} found.`;
  void vscode.window.showInformationMessage(`HumanReadable: ${summary}`);
}

export function activate(context: vscode.ExtensionContext): void {
  const configs = new ProjectConfigs();
  const controller = new DiagnosticsController(configs);
  const configWatcher = vscode.workspace.createFileSystemWatcher(`**/${CONFIG_FILE_NAME}`);
  const reloadConfigs = (): void => {
    configs.clear();
    controller.refreshAllOpenDocuments();
  };
  context.subscriptions.push(
    controller,
    configWatcher,
    configWatcher.onDidCreate(reloadConfigs),
    configWatcher.onDidChange(reloadConfigs),
    configWatcher.onDidDelete(reloadConfigs),
    vscode.workspace.onDidOpenTextDocument((document) => void controller.refresh(document)),
    vscode.workspace.onDidChangeTextDocument((event) => controller.scheduleRefresh(event.document)),
    vscode.workspace.onDidCloseTextDocument((document) => controller.forget(document)),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("humanreadable")) {
        controller.refreshAllOpenDocuments();
      }
    }),
    vscode.commands.registerCommand("humanreadable.analyzeFile", () => analyzeActiveFile(controller)),
    vscode.commands.registerCommand("humanreadable.showReport", () => showProjectReport(readUserSettings())),
    vscode.window.onDidChangeActiveTextEditor((editor) => controller.showScore(editor?.document)),
  );
  // Files already open when the extension starts are analyzed right away.
  controller.refreshAllOpenDocuments();
}

export function deactivate(): void {
  // Nothing to clean up: everything is registered in context.subscriptions.
}
