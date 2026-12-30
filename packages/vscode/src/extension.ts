import { existsSync } from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import {
  analyzeSource,
  CONFIG_FILE_NAME,
  ConfigError,
  configToAnalyzeOptions,
  findConfig,
  isIgnored,
  isProtected,
  mergeAnalyzeOptions,
  type LoadedConfig,
  useBundledWasm,
  DEFAULT_ALLOWED_NUMBERS,
  DEFAULT_MAX_FILE_LINES,
  DEFAULT_MAX_FUNCTION_LINES,
  DEFAULT_MAX_PARAMETERS,
  DEFAULT_MAX_NESTING_DEPTH,
  fileScore,
  fixSource,
  languageFromFileName,
  type AnalyzeOptions,
  type Issue,
} from "@humanreadable/core";
import { chooseLanguage, setLanguage, translate, translateMessage } from "./language";
import { HumanReadableCodeActions } from "./fixes";
import { ProjectAnalyzer } from "./projectAnalyzer";
import { showProjectReport } from "./report";
import { replaceText } from "./projectFixes";
import { SidePanel, type IssueSource } from "./sidePanel";
import { extractConstantCommand, extractPartialCommand, harmonizeNamesCommand } from "./structural";

const DIAGNOSTIC_SOURCE = "HumanReadable";
// Waiting a little after each keystroke avoids re-analyzing the file on every letter typed.
const REFRESH_DELAY_MS = 500;
// Position of the score in the status bar: a high value keeps it near the other language items.
const STATUS_BAR_PRIORITY = 100;

function toDiagnostic(issue: Issue): vscode.Diagnostic {
  const range = new vscode.Range(issue.start.row, issue.start.column, issue.end.row, issue.end.column);
  const severity =
    issue.severity === "warning" ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information;
  const diagnostic = new vscode.Diagnostic(range, translateMessage(issue.message), severity);
  diagnostic.source = DIAGNOSTIC_SOURCE;
  diagnostic.code = issue.ruleId;
  return diagnostic;
}

/** Reads the user's HumanReadable settings (File > Preferences > Settings). */
function readUserSettings(): AnalyzeOptions {
  const settings = vscode.workspace.getConfiguration("humanreadable");
  return {
    maxFunctionLines: settings.get<number>("maxFunctionLines", DEFAULT_MAX_FUNCTION_LINES),
    maxFileLines: settings.get<number>("maxFileLines", DEFAULT_MAX_FILE_LINES),
    maxParameters: settings.get<number>("maxParameters", DEFAULT_MAX_PARAMETERS),
    maxNestingDepth: settings.get<number>("maxNestingDepth", DEFAULT_MAX_NESTING_DEPTH),
    allowedNames: settings.get<string[]>("allowedNames", []),
    allowedNumbers: settings.get<number[]>("allowedNumbers", [...DEFAULT_ALLOWED_NUMBERS]),
  };
}

/** The language of the settings, or else the one of VS Code. */
function readLanguage(): void {
  setLanguage(chooseLanguage(vscode.workspace.getConfiguration("humanreadable").get<string>("language", "auto"), vscode.env.language));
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
class DiagnosticsController implements vscode.Disposable, IssueSource {
  private readonly diagnostics = vscode.languages.createDiagnosticCollection("humanreadable");
  private readonly pendingRefreshes = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly scores = new Map<string, number>();
  private readonly issuesByDocument = new Map<string, Issue[]>();
  private readonly statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, STATUS_BAR_PRIORITY);
  private readonly updates = new vscode.EventEmitter<vscode.TextDocument>();
  /** Fires each time the issues of a document change, so the side panel can follow. */
  readonly onDidUpdate = this.updates.event;

  constructor(private readonly configs: ProjectConfigs) {}

  async refresh(document: vscode.TextDocument): Promise<void> {
    const language = languageFromFileName(document.fileName);
    if (!language) {
      return;
    }
    const analyzedVersion = document.version;
    try {
      const options = await this.optionsFor(document);
      if (!options) {
        this.diagnostics.delete(document.uri);
        return;
      }
      const issues = await analyzeSource(document.getText(), language, options);
      // The user may have typed or closed the file during the analysis: never show outdated results.
      if (document.isClosed || document.version !== analyzedVersion) {
        return;
      }
      this.diagnostics.set(document.uri, issues.map(toDiagnostic));
      this.issuesByDocument.set(document.uri.toString(), issues);
      this.scores.set(document.uri.toString(), fileScore(issues, document.lineCount));
      this.updates.fire(document);
      this.showScore(vscode.window.activeTextEditor?.document);
    } catch (error) {
      console.error(`${DIAGNOSTIC_SOURCE} could not analyze ${document.fileName}`, error);
    }
  }

  /** Analysis options for a file, or undefined when the project's config ignores it. */
  async optionsFor(document: vscode.TextDocument): Promise<AnalyzeOptions | undefined> {
    const loaded = await this.configs.forFile(document.fileName);
    if (loaded && isIgnored(document.fileName, loaded.directory, loaded.config.ignore ?? [])) {
      return undefined;
    }
    // The project's .humanreadable.json is shared with the team, so it wins over personal settings.
    return mergeAnalyzeOptions(readUserSettings(), loaded ? configToAnalyzeOptions(loaded) : {}, {
      fileName: document.fileName,
    });
  }

  issuesOf(document: vscode.TextDocument): readonly Issue[] {
    return this.issuesByDocument.get(document.uri.toString()) ?? [];
  }

  scoreOf(document: vscode.TextDocument): number | undefined {
    return this.scores.get(document.uri.toString());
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
    this.issuesByDocument.delete(document.uri.toString());
    this.updates.fire(document);
  }

  /** Shows the readability score of the active file in the status bar, or hides it. */
  showScore(document: vscode.TextDocument | undefined): void {
    const score = document ? this.scores.get(document.uri.toString()) : undefined;
    if (score === undefined) {
      this.statusBar.hide();
      return;
    }
    this.statusBar.text = `$(eye) ${score}/100`;
    this.statusBar.tooltip = translate("HumanReadable score of this file. Click to open the panel.");
    this.statusBar.command = "humanreadable.openPanel";
    this.statusBar.show();
  }

  issueCount(document: vscode.TextDocument): number {
    return this.diagnostics.get(document.uri)?.length ?? 0;
  }

  dispose(): void {
    this.pendingRefreshes.forEach((timer) => clearTimeout(timer));
    this.diagnostics.dispose();
    this.statusBar.dispose();
    this.updates.dispose();
  }
}

/** The edits that apply every safe fix to a document, used by the "fix on save" setting. */
async function safeFixEdits(controller: DiagnosticsController, document: vscode.TextDocument): Promise<vscode.TextEdit[]> {
  const language = languageFromFileName(document.fileName);
  const options = language ? await controller.optionsFor(document) : undefined;
  if (!language || !options) {
    return [];
  }
  const fixed = await fixSource(document.getText(), language, options);
  if (fixed.applied.length === 0) {
    return [];
  }
  const whole = new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length));
  return [vscode.TextEdit.replace(whole, fixed.source)];
}

/** Applies every safe fix to a file, pass after pass, as one undoable edit. Gives back how many fixes were applied. */
async function fixFile(controller: DiagnosticsController, uri?: vscode.Uri, quiet = false): Promise<number> {
  const tell = (message: string): void => {
    if (!quiet) {
      void vscode.window.showInformationMessage(`HumanReadable: ${message}`);
    }
  };
  const document = uri ? await vscode.workspace.openTextDocument(uri) : vscode.window.activeTextEditor?.document;
  const language = document ? languageFromFileName(document.fileName) : undefined;
  const options = document ? await controller.optionsFor(document) : undefined;
  if (!document || !language || !options) {
    tell(translate("nothing to fix in this file."));
    return 0;
  }
  const fixed = await fixSource(document.getText(), language, options);
  if (fixed.applied.length === 0) {
    const left = controller.issuesOf(document).length;
    tell(left > 0 ? translate("no automatic fix here. What is left needs a choice only you or your AI can make: {count}.", { count: left }) : translate("no issue in this file."));
    return 0;
  }
  const edit = new vscode.WorkspaceEdit();
  replaceText(edit, document, fixed.source);
  await vscode.workspace.applyEdit(edit);
  tell(translate("Fixes applied: {count}", { count: fixed.applied.length }));
  return fixed.applied.length;
}

async function analyzeActiveFile(controller: DiagnosticsController): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showInformationMessage(`HumanReadable: ${translate("open a file to analyze it.")}`);
    return;
  }
  if (!languageFromFileName(editor.document.fileName)) {
    void vscode.window.showInformationMessage(`HumanReadable: ${translate("this file type is not supported yet.")}`);
    return;
  }
  await controller.refresh(editor.document);
  const count = controller.issueCount(editor.document);
  const summary = count === 0 ? translate("no issue in this file.") : translate("issues found: {count}.", { count });
  void vscode.window.showInformationMessage(`HumanReadable: ${summary}`);
}

/** The commands of the command palette and the light bulb. */
function registerCommands(
  controller: DiagnosticsController,
  panel: SidePanel,
  analyzer: ProjectAnalyzer,
): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand("humanreadable.analyzeFile", () => analyzeActiveFile(controller)),
    vscode.commands.registerCommand("humanreadable.showReport", () => showProjectReport(analyzer, readUserSettings())),
    vscode.commands.registerCommand("humanreadable.fixFile", (uri?: vscode.Uri, quiet?: boolean) => fixFile(controller, uri, quiet)),
    vscode.commands.registerCommand("humanreadable.cleanProject", () => panel.showCleanup()),
    vscode.commands.registerCommand("humanreadable.refreshPanel", () => panel.refresh()),
    // VS Code creates the focus command itself, from the id of the view in package.json.
    vscode.commands.registerCommand("humanreadable.openPanel", () => vscode.commands.executeCommand("humanreadable.panel.focus")),
    vscode.commands.registerCommand("humanreadable.extractConstant", (uri: vscode.Uri, row: number) =>
      extractConstantCommand(uri, row, readUserSettings()),
    ),
    vscode.commands.registerCommand("humanreadable.extractPartial", () => extractPartialCommand(readUserSettings())),
    vscode.commands.registerCommand("humanreadable.harmonizeNames", () => {
      const document = vscode.window.activeTextEditor?.document;
      return document ? harmonizeNamesCommand(controller.issuesOf(document), document) : undefined;
    }),
    vscode.languages.registerCodeActionsProvider(
      { scheme: "file" },
      new HumanReadableCodeActions((document) => controller.issuesOf(document), async (document) => isProtected(document.fileName, (await controller.optionsFor(document)) ?? {})),
      { providedCodeActionKinds: HumanReadableCodeActions.providedCodeActionKinds },
    ),
  ];
}

/** Re-reads every .humanreadable.json when one is created, changed or deleted. */
function watchProjectConfigs(configs: ProjectConfigs, controller: DiagnosticsController): vscode.Disposable[] {
  const watcher = vscode.workspace.createFileSystemWatcher(`**/${CONFIG_FILE_NAME}`);
  const reload = (): void => {
    configs.clear();
    controller.refreshAllOpenDocuments();
  };
  return [watcher, watcher.onDidCreate(reload), watcher.onDidChange(reload), watcher.onDidDelete(reload)];
}

export function activate(context: vscode.ExtensionContext): void {
  readLanguage();
  // The packaged extension carries its WebAssembly files in dist/; during development they come from node_modules.
  const bundledWasm = path.join(context.extensionPath, "dist", "wasm");
  const wasmFolder = existsSync(bundledWasm) ? bundledWasm : undefined;
  if (wasmFolder) {
    useBundledWasm(wasmFolder);
  }
  // The project analysis runs in a worker thread and keeps its results between sessions.
  const storage = context.storageUri ?? context.globalStorageUri;
  const analyzer = new ProjectAnalyzer({ wasmFolder, cacheFile: path.join(storage.fsPath, "analysis-cache.json") });
  const configs = new ProjectConfigs();
  const controller = new DiagnosticsController(configs);
  const { version } = context.extension.packageJSON as { version: string };
  const panel = new SidePanel(context.extensionUri, version, controller, analyzer, readUserSettings, path.join(storage.fsPath, "score-history.json"));
  context.subscriptions.push(
    controller,
    panel,
    analyzer,
    ...watchProjectConfigs(configs, controller),
    ...registerCommands(controller, panel, analyzer),
    vscode.workspace.onDidOpenTextDocument((document) => void controller.refresh(document)),
    vscode.workspace.onDidChangeTextDocument((event) => controller.scheduleRefresh(event.document)),
    vscode.workspace.onDidCloseTextDocument((document) => controller.forget(document)),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("humanreadable")) {
        readLanguage();
        panel.changeLanguage();
        controller.refreshAllOpenDocuments();
        panel.refresh();
      }
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) => controller.showScore(editor?.document)),
    vscode.workspace.onWillSaveTextDocument((event) => {
      if (vscode.workspace.getConfiguration("humanreadable").get<boolean>("fixOnSave", false)) {
        event.waitUntil(safeFixEdits(controller, event.document));
      }
    }),
  );
  // Files already open when the extension starts are analyzed right away.
  controller.refreshAllOpenDocuments();
}

export function deactivate(): void {
  // Nothing to clean up: everything is registered in context.subscriptions.
}
