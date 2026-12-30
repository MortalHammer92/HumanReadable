import * as path from "node:path";
import * as vscode from "vscode";
import {
  agentPrompt,
  acceptInProject,
  addFolderTo,
  BASELINE_FILE,
  findConfig,
  isProvenFix,
  nextSteps,
  onlyNewIssues,
  pathKey,
  readBaseline,
  saveBaseline,
  turnRuleOff,
  changedFiles,
  languageFromFileName,
  toAgentTasks,
  type AnalyzeOptions,
  type FileReport,
  type Issue,
  type ProjectReport,
  type UndoSetting,
} from "@humanreadable/core";
import { connectWithConsent, disconnect, readConnection } from "./agents";
import { claudeHandover, giveToClaude, MAX_PROMPT_CHARACTERS } from "./claudeCode";
import { PanelPage, type PanelRequest, type PanelTab, type ProjectScope } from "./panelPage";
import { measureOf, recordScore } from "./projectHistory";
import { cleanupView, fileView, GOAL_STEPS, hasSafeFix, LANGUAGE_RULE_ID, projectView, withLiveFile } from "./panelState";
import type { ProjectAnalyzer } from "./projectAnalyzer";
import { translate, translateMessage } from "./language";
import { removeChecked } from "./cleanup";
import { fixChangedFiles, fixProject } from "./projectFixes";
import { DiskCheck } from "./diskCheck";
import { CalmTimer, listWatchedFiles, Refresher, watchProject } from "./projectChanges";
import { listWorkspaceFiles } from "./report";

// Waiting a little after a save lets several quick saves start only one project analysis.
const SAVE_REFRESH_DELAY_MS = 800;
// Changes made while VS Code was in the background can go unnoticed: coming back to it reads the project again, but not at every click.
const MIN_TIME_BETWEEN_VISITS_MS = 10_000;
// Above this, drawing the project at each keystroke would slow the typing down.
const MAX_LIVE_VIEW_MS = 80;

// In the background, the analysis of a large project must not keep the computer busy: it rests longer than it works.
const REST_PER_WORK = 5;
// Length of the day in an ISO date.
const DAY_LENGTH = 10;

/** What the panel needs from the diagnostics: the issues and settings of each analyzed file. */
export interface IssueSource {
  issuesOf(document: vscode.TextDocument): readonly Issue[];
  scoreOf(document: vscode.TextDocument): number | undefined;
  optionsFor(document: vscode.TextDocument): Promise<AnalyzeOptions | undefined>;
  refresh(document: vscode.TextDocument): Promise<void>;
  onDidUpdate: vscode.Event<vscode.TextDocument>;
}

function workspaceFolder(): vscode.WorkspaceFolder {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    throw new Error(translate("Open a folder first."));
  }
  return folder;
}

function byScore(first: FileReport, second: FileReport): number {
  return first.score - second.score;
}

/** The HumanReadable panel, on the right side of the window: the open file, the project and its cleanup. */
export class SidePanel implements vscode.Disposable {
  private readonly page: PanelPage;
  private readonly subscriptions: vscode.Disposable[];
  private readonly project = new Refresher(() => this.readProject(), (failure) => this.page.update({ project: undefined, projectStatus: { failure } }));
  private readonly cleanup = new Refresher(() => this.readCleanup(), (failure) => this.page.update({ cleanup: undefined, cleanupStatus: { failure } }));
  /** The last code file shown. It stays on screen when the user moves to a chat or a terminal. */
  private document?: vscode.TextDocument;
  private readonly guide = new Refresher(() => this.readGuide(), (failure) => this.page.update({ guide: undefined, guideStatus: { failure } }));
  /** The whole project, as last analyzed. */
  private report?: ProjectReport;
  private projectFiles: FileReport[] = [];
  private tab: PanelTab = "file";
  /** The tab that a command asked for, until the user chooses another one. */
  private askedTab?: PanelTab;
  /** Takes the last change of the settings back. */
  private undoSetting?: UndoSetting;
  private projectOutdated = true;
  private cleanupOutdated = true;
  private guideOutdated = true;
  private scope: ProjectScope = "all";
  /** Whether the AI agents of this project read the diagnosis: it is then kept up to date even when the panel is hidden. */
  private agentsConnected = false;
  private lastAnalysisMs = 0;
  private updatedAt = 0;
  private lastViewMs = 0;
  /** Files whose unsaved text is counted in the report. */
  private readonly unsavedFiles = new Set<string>();
  /** The terminal where Claude Code works on what it was given last. */
  private claudeTerminal?: vscode.Terminal;
  private readonly diskCheck = new DiskCheck({
    listFiles: listWatchedFiles,
    isNeeded: () => this.isWatched || this.agentsConnected,
    onChange: () => this.scheduleProjectRefresh(),
  });
  private readonly changeTimer = new CalmTimer(() => this.refreshAfterChange());

  constructor(
    extensionUri: vscode.Uri,
    version: string,
    private readonly source: IssueSource,
    private readonly analyzer: ProjectAnalyzer,
    private readonly userSettings: () => AnalyzeOptions,
    private readonly historyFile: string,
  ) {
    this.page = new PanelPage(extensionUri, (request) => void this.answer(request), () => this.showCurrentTab());
    this.page.update({ version });
    const projectChanged = (): void => this.scheduleProjectRefresh();
    this.subscriptions = [
      vscode.window.registerWebviewViewProvider("humanreadable.panel", this.page),
      source.onDidUpdate((document) => this.followDocument(document)),
      vscode.window.onDidChangeActiveTextEditor((editor) => this.followDocument(editor?.document)),
      ...watchProject(projectChanged, () => {
        if (Date.now() - this.updatedAt > MIN_TIME_BETWEEN_VISITS_MS) {
          projectChanged();
        }
      }),
      source.onDidUpdate((document) => this.updateLive(document)),
      vscode.window.onDidCloseTerminal((terminal) => this.forgetClaude(terminal)),
    ];
    this.followDocument(vscode.window.activeTextEditor?.document);
    void this.followAgents();
  }

  /** Brings the diagnosis up to date when a project whose agents read it is opened. */
  private async followAgents(): Promise<void> {
    if (vscode.workspace.workspaceFolders?.[0] && (await this.showConnection())) {
      await this.project.run();
    }
  }

  private async showConnection(): Promise<boolean> {
    const { connected, checkedBy } = await readConnection(workspaceFolder().uri.fsPath);
    this.agentsConnected = connected;
    this.page.update({ agentsConnected: connected, checkedBy });
    return connected;
  }

  /** Draws the page again in the language that was just chosen. */
  changeLanguage(): void {
    this.page.changeLanguage();
  }

  /** Reads everything again, e.g. after a setting changed or HumanReadable made a commit. */
  refresh(): void {
    this.projectOutdated = true;
    this.cleanupOutdated = true;
    this.guideOutdated = true;
    this.showCurrentTab();
  }

  private followDocument(updated: vscode.TextDocument | undefined): void {
    const active = vscode.window.activeTextEditor?.document;
    if (active && languageFromFileName(active.fileName) && this.document !== active) {
      this.document = active;
      this.page.update({ done: undefined });
    }
    if (this.document?.isClosed) {
      this.document = undefined;
    }
    if (!updated || updated === this.document || !this.document) {
      void this.showFile();
    }
  }

  /** Does only the work of the visible tab: a hidden panel costs nothing. */
  private showCurrentTab(): void {
    if (!this.page.isVisible) {
      return;
    }
    if (this.tab === "file") {
      void this.showFile();
    } else if (this.tab === "project" && this.projectOutdated) {
      void this.project.run();
    } else if (this.tab === "guide" && this.guideOutdated) {
      void this.guide.run();
    } else if (this.tab === "cleanup" && this.cleanupOutdated) {
      void this.cleanup.run();
    }
  }

  private async showFile(): Promise<void> {
    if (!this.page.isVisible) {
      return;
    }
    const document = this.document;
    const language = document && languageFromFileName(document.fileName);
    if (!document || !language || this.source.scoreOf(document) === undefined) {
      this.page.update({ file: undefined });
      return;
    }
    const version = document.version;
    const options = await this.source.optionsFor(document);
    const file = { name: path.basename(document.fileName), version, source: document.getText(), language };
    const view = options && (await fileView(file, this.source.issuesOf(document), options));
    // The user may have typed or changed file meanwhile: a newer update is on its way.
    if (document === this.document && document.version === version) {
      this.page.update({ file: view });
    }
  }

  private async readProject(): Promise<void> {
    const folder = workspaceFolder();
    const root = folder.uri.fsPath;
    this.projectOutdated = false;
    await this.diskCheck.remember();
    const startedAt = Date.now();
    const { fileNames, options, settings } = await listWorkspaceFiles(folder, this.userSettings());
    const report = await this.analyzer.analyze(root, fileNames, options, (done, total) => this.page.update({ projectStatus: { done, total } }));
    this.lastAnalysisMs = Date.now() - startedAt;
    this.report = report;
    this.unsavedFiles.clear();
    this.updatedAt = Date.now();
    // The curve is a comfort: failing to save it must not hide the report.
    const history = await recordScore(this.historyFile, report, measureOf(settings), new Date()).catch(() => undefined);
    this.page.update({ history });
    await this.showProject(root, report);
  }

  /** Counts what the user is typing right away. The next analysis then reads the saved files. */
  private updateLive(document: vscode.TextDocument): void {
    const key = pathKey(document.fileName);
    if (document.isClosed) {
      if (this.unsavedFiles.has(key)) {
        this.scheduleProjectRefresh();
      }
      return;
    }
    const isShown = this.tab === "project" && this.page.isVisible && this.lastViewMs < MAX_LIVE_VIEW_MS;
    const updated = this.report && document.isDirty && isShown ? withLiveFile(this.report, document.fileName, this.source.issuesOf(document), document.lineCount) : undefined;
    if (updated) {
      this.report = updated;
      this.unsavedFiles.add(key);
      this.updatedAt = Date.now();
      void this.showProject(workspaceFolder().uri.fsPath, updated);
    }
  }

  private async showProject(root: string, report: ProjectReport): Promise<void> {
    const startedAt = Date.now();
    const scope = this.scope;
    const changed = scope === "changed" ? new Set((await changedFiles(root)).map(pathKey)) : undefined;
    const baseline = await readBaseline(root);
    const shown = scope === "new" && baseline ? onlyNewIssues(root, report, baseline) : report;
    if (scope === this.scope) {
      this.projectFiles = shown.files.filter((file) => !changed || changed.has(pathKey(file.fileName)));
      const pictureDay = baseline?.takenAt.slice(0, DAY_LENGTH);
      this.page.update({ project: projectView(root, shown, this.projectFiles), projectStatus: undefined, pictureDay, updatedAt: this.updatedAt });
    }
    this.lastViewMs = Date.now() - startedAt;
  }

  private async readGuide(): Promise<void> {
    const folder = workspaceFolder();
    this.guideOutdated = false;
    const { fileNames } = await listWorkspaceFiles(folder, {});
    const guide = await this.analyzer.guide(folder.uri.fsPath, fileNames, (done, total) => this.page.update({ guideStatus: { done, total } }));
    this.page.update({ guide, guideStatus: undefined });
  }

  private async readCleanup(): Promise<void> {
    const folder = workspaceFolder();
    this.cleanupOutdated = false;
    const { fileNames } = await listWorkspaceFiles(folder, {});
    const plan = await this.analyzer.planCleanup(folder.uri.fsPath, fileNames);
    this.page.update({ cleanup: cleanupView(folder.uri.fsPath, plan), cleanupStatus: undefined });
  }

  private async answer(request: PanelRequest): Promise<void> {
    try {
      await this.run(request);
    } catch (error) {
      void vscode.window.showErrorMessage(`HumanReadable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async run(request: PanelRequest): Promise<void> {
    // Each request goes to the handler of its own type, which TypeScript cannot follow through the table.
    await (this.handlers[request.type] as (asked: PanelRequest) => unknown)(request);
  }

  private readonly handlers: { [Type in PanelRequest["type"]]: (request: Extract<PanelRequest, { type: Type }>) => unknown } = {
    ready: ({ tab }) => this.openTab(this.askedTab ?? tab),
    tab: ({ tab }) => {
      this.askedTab = undefined;
      this.openTab(tab);
    },
    fixFile: () => this.fixOpenFile(),
    fixIssue: ({ position, version }) => this.fixIssue(position, version),
    undo: () => this.undo(),
    openIssue: ({ line }) => this.document && this.open(this.document.uri, line),
    openFile: (request) => this.open(vscode.Uri.joinPath(workspaceFolder().uri, request.path), request.line ?? 1),
    scope: ({ scope }) => this.changeScope(scope),
    fixProject: () => this.fixManyFiles(),
    connectAgents: ({ connected }) => this.connect(connected),
    leaveOut: ({ folder }) => this.changeFolder("leaveOut", folder),
    protect: ({ folder }) => this.changeFolder("protect", folder),
    accept: ({ accepted }) => this.accept(accepted),
    acceptLanguages: () => this.acceptLanguages(),
    takePicture: () => this.takePicture(),
    readGuide: () => {
      this.page.update({ guide: undefined, guideStatus: undefined });
      return this.guide.run();
    },
    copyForAI: ({ scope }) => this.copyForAI(scope),
    giveToClaude: ({ scope }) => this.giveToClaude(scope),
    // VS Code then tells every part of the extension, this panel included.
    language: ({ language }) => vscode.workspace.getConfiguration("humanreadable").update("language", language, vscode.ConfigurationTarget.Global),
    copyReview: () => this.copyReview(),
    reviewWithClaude: () => this.reviewWithClaude(),
    showClaude: () => this.claudeTerminal?.show(),
    clean: ({ keys }) => this.clean(keys),
    scanCleanup: () => {
      this.page.update({ cleanup: undefined, cleanupStatus: undefined });
      return this.cleanup.run();
    },
  };

  private openTab(tab: PanelTab): void {
    this.tab = tab;
    this.page.update({ tab, hasClaude: claudeHandover() !== undefined });
    this.showCurrentTab();
  }

  /** Opens the panel on the cleanup list. */
  async showCleanup(): Promise<void> {
    this.askedTab = "cleanup";
    this.openTab("cleanup");
    await vscode.commands.executeCommand("humanreadable.panel.focus");
  }

  private async clean(keys: string[]): Promise<void> {
    const text = await removeChecked(workspaceFolder(), this.analyzer, keys);
    if (text) {
      this.page.update({ done: { text, canUndo: false } });
      this.refresh();
    }
  }

  private async changeFolder(change: "leaveOut" | "protect", folder: string): Promise<void> {
    const setting = change === "protect" ? "protected" : "ignore";
    this.undoSetting = await addFolderTo(setting, workspaceFolder().uri.fsPath, folder);
    const effect = change === "protect" ? translate("{what} is protected from now on: checked, never changed.", { what: folder }) : translate("{what} is left out from now on.", { what: folder });
    this.showSettingChange(effect, setting);
  }

  private async accept(accepted: string | number): Promise<void> {
    this.undoSetting = await acceptInProject(workspaceFolder().uri.fsPath, accepted);
    const setting = typeof accepted === "number" ? "allowedNumbers" : "allowedNames";
    this.showSettingChange(translate("{what} is accepted everywhere from now on.", { what: accepted }), setting);
  }

  /** From now on, "New issues" only shows what was not there today. */
  private async takePicture(): Promise<void> {
    if (!this.report) {
      return;
    }
    const root = workspaceFolder().uri.fsPath;
    await saveBaseline(root, this.report, new Date());
    this.page.update({ done: { text: translate("Picture taken ({file}). Commit it to share it with your team.", { file: BASELINE_FILE }), canUndo: false } });
    await this.showProject(root, this.report);
  }

  private async acceptLanguages(): Promise<void> {
    this.undoSetting = await turnRuleOff(workspaceFolder().uri.fsPath, LANGUAGE_RULE_ID);
    this.showSettingChange(translate("Names in two languages are accepted from now on."), "rules");
  }

  /** Reads the project again with its new settings, and says what changed. */
  private showSettingChange(effect: string, setting: string): void {
    const text = `${effect} ${translate("(Setting \"{setting}\" in .humanreadable.json.)", { setting })}`;
    this.page.update({ project: undefined, done: { text, canUndo: true } });
    this.refresh();
  }

  private async open(uri: vscode.Uri, line: number): Promise<void> {
    const position = new vscode.Position(Math.max(0, line - 1), 0);
    await vscode.window.showTextDocument(uri, { selection: new vscode.Range(position, position) });
  }

  private async fixOpenFile(): Promise<void> {
    const document = this.document;
    if (document) {
      await this.reportFix(document, () => vscode.commands.executeCommand<number>("humanreadable.fixFile", document.uri, true));
    }
  }

  private async fixIssue(position: number, version: number): Promise<void> {
    const document = this.document;
    const fix = document && this.source.issuesOf(document)[position]?.fix;
    // The positions of an older version of the text would change the wrong lines.
    if (!document || !fix || document.version !== version) {
      return;
    }
    const language = languageFromFileName(document.fileName);
    const issue = this.source.issuesOf(document)[position];
    if (fix.safety === "safe" && issue && language && !(await isProvenFix(document.getText(), issue, language))) {
      this.page.update({ done: { text: translate("Not applied: this change could not be proven safe. Change it by hand or with your AI."), canUndo: false } });
      return;
    }
    await this.reportFix(document, async () => {
      const edit = new vscode.WorkspaceEdit();
      const metadata = { label: translateMessage(fix.title), needsConfirmation: fix.safety === "structural" };
      for (const change of fix.edits) {
        const range = new vscode.Range(change.start.row, change.start.column, change.end.row, change.end.column);
        edit.replace(document.uri, range, change.newText, metadata);
      }
      return (await vscode.workspace.applyEdit(edit)) ? 1 : 0;
    });
  }

  /** Applies a fix to the open file, then says what the score became. */
  private async reportFix(document: vscode.TextDocument, applyFix: () => Thenable<number>): Promise<void> {
    this.undoSetting = undefined;
    const before = this.source.scoreOf(document);
    const count = await applyFix();
    await this.source.refresh(document);
    if (count > 0) {
      const after = this.source.scoreOf(document);
      const gain = before === after ? "" : ` (${before} → ${after})`;
      const text = `${translate("Fixes applied: {count}", { count })}${gain}`;
      this.page.update({ done: { text, canUndo: true } });
    }
  }

  private async undo(): Promise<void> {
    if (this.undoSetting) {
      const isUndone = await this.undoSetting();
      this.undoSetting = undefined;
      this.page.update({ project: undefined, done: isUndone ? undefined : { text: translate("Not undone: .humanreadable.json was changed since. Change it by hand."), canUndo: false } });
      this.refresh();
      return;
    }
    if (this.document) {
      await vscode.window.showTextDocument(this.document);
      await vscode.commands.executeCommand("undo");
      this.page.update({ done: undefined });
    }
  }

  private changeScope(scope: ProjectScope): Promise<void> {
    this.scope = scope;
    this.page.update({ scope, project: undefined, projectStatus: undefined });
    return this.project.run();
  }

  private async fixManyFiles(): Promise<void> {
    const fixable = this.projectFiles.filter((file) => file.issues.some(hasSafeFix)).sort(byScore);
    const text = this.scope === "changed"
      ? await fixChangedFiles(fixable.map((file) => file.fileName), (document) => this.source.optionsFor(document))
      : await fixProject(workspaceFolder(), this.analyzer, this.userSettings());
    if (text) {
      this.page.update({ done: { text, canUndo: false } });
      this.refresh();
    }
  }

  /** Instructions for the issues that rules cannot fix, in the open file or among the corrections that help the project most. */
  private async promptFor(scope: "file" | "project"): Promise<string> {
    const document = this.document;
    const goal = scope === "project" ? nextSteps(this.projectFiles, GOAL_STEPS).map(({ file, issue }) => ({ fileName: file.fileName, issues: [issue] })) : [];
    const chosen = document && scope === "file" ? [{ fileName: document.fileName, issues: this.source.issuesOf(document) }] : goal;
    const tasks = chosen.flatMap((file) =>
      toAgentTasks(vscode.workspace.asRelativePath(file.fileName), file.issues.filter((issue) => scope === "project" || !hasSafeFix(issue))),
    );
    const config = await findConfig(workspaceFolder().uri.fsPath);
    return agentPrompt(tasks, MAX_PROMPT_CHARACTERS, config?.config.testCommand);
  }

  /** Connects the AI agents of this project, after asking, or takes everything out again. */
  private async connect(connected: boolean): Promise<void> {
    const root = workspaceFolder().uri.fsPath;
    if (!connected) {
      await disconnect(root);
    } else if (!(await connectWithConsent(root))) {
      return;
    }
    if (await this.showConnection()) {
      this.page.update({ done: { text: translate("Connected. Open a new session of your AI so that it reads its new settings."), canUndo: false } });
      await this.project.run();
    }
  }

  private async copyForAI(scope: "file" | "project"): Promise<void> {
    await vscode.env.clipboard.writeText(await this.promptFor(scope));
    this.page.update({ done: { text: translate("Copied. Paste it in Codex, Gemini, Copilot or any other AI."), canUndo: false } });
  }

  private async giveToClaude(scope: "file" | "project"): Promise<void> {
    const prompt = await this.promptFor(scope);
    if (scope === "file" && this.document?.isDirty) {
      // Claude reads the files on the disk: it must see what is in the editor.
      await this.document.save();
    }
    const folder = workspaceFolder();
    const given = await giveToClaude(prompt, folder.uri);
    if (given?.handover === "prefilled") {
      this.page.update({ done: { text: translate("Ready in Claude Code: press Enter there to start."), canUndo: false } });
    } else if (given?.terminal) {
      this.claudeTerminal = given.terminal;
      const isFile = scope === "file" && this.document;
      const issuesAtStart = isFile ? this.source.issuesOf(isFile).length : this.projectFiles.reduce((sum, file) => sum + file.issues.length, 0);
      this.page.update({ done: undefined, claude: { scope, subject: isFile ? path.basename(isFile.fileName) : folder.name, issuesAtStart } });
    }
  }

  /** What the last changes may have broken, to be read by an AI that did not write them. */
  private async readReview(): Promise<string> {
    const folder = workspaceFolder();
    return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `HumanReadable: ${translate("comparing the code before and after…")}` }, async () => {
      const { fileNames, options, testCommand } = await listWorkspaceFiles(folder, this.userSettings());
      return this.analyzer.review(folder.uri.fsPath, fileNames, options, testCommand);
    });
  }

  private async copyReview(): Promise<void> {
    await vscode.env.clipboard.writeText(await this.readReview());
    this.page.update({ done: { text: translate("Review copied. Paste it in a new session of your AI: it judges better what it did not write itself."), canUndo: false } });
  }

  private async reviewWithClaude(): Promise<void> {
    const review = await this.readReview();
    const given = await giveToClaude(review.slice(0, MAX_PROMPT_CHARACTERS), workspaceFolder().uri);
    if (given?.handover === "prefilled") {
      this.page.update({ done: { text: translate("Ready in Claude Code: press Enter there to start."), canUndo: false } });
    }
  }

  private forgetClaude(closed: vscode.Terminal): void {
    if (closed === this.claudeTerminal) {
      this.claudeTerminal = undefined;
      this.page.update({ claude: undefined });
    }
  }

  /** Whether the user looks at results about the whole project. */
  private get isWatched(): boolean {
    return this.tab !== "file" && this.page.isVisible;
  }

  private scheduleProjectRefresh(): void {
    this.projectOutdated = true;
    this.cleanupOutdated = true;
    this.guideOutdated = true;
    if (!this.isWatched && !this.agentsConnected) {
      return;
    }
    // The guide and the cleanup are slower, and change little between two saves.
    const isQuick = this.isWatched && this.tab === "project";
    this.changeTimer.ask(isQuick ? SAVE_REFRESH_DELAY_MS : Math.max(SAVE_REFRESH_DELAY_MS, this.lastAnalysisMs * REST_PER_WORK));
  }

  private refreshAfterChange(): void {
    this.showCurrentTab();
    if (this.agentsConnected && this.projectOutdated) {
      void this.project.run();
    }
  }

  dispose(): void {
    this.changeTimer.dispose();
    this.diskCheck.dispose();
    this.subscriptions.forEach((subscription) => subscription.dispose());
  }
}
