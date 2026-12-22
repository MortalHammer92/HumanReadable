import * as path from "node:path";
import * as vscode from "vscode";
import { changedFiles, projectScore, type AnalyzeOptions, type FileReport, type Issue, type ProjectReport } from "@humanreadable/core";
import { OverviewView } from "./overview";
import { cleanupNodes, issuesByRule, projectNodes, ruleTitle, type PanelNode } from "./panelNodes";
import type { ProjectAnalyzer } from "./projectAnalyzer";
import { listWorkspaceFiles } from "./report";

export type { PanelNode } from "./panelNodes";

// Waiting a little after a save lets several quick saves start only one project analysis.
const SAVE_REFRESH_DELAY_MS = 1500;
// Shown in the "when" clauses of package.json to switch between the two scope buttons.
const CHANGED_ONLY_CONTEXT = "humanreadable.changedOnly";

/** What the "Open file" section needs from the diagnostics: the issues and score of each analyzed file. */
export interface IssueSource {
  issuesOf(document: vscode.TextDocument): readonly Issue[];
  scoreOf(document: vscode.TextDocument): number | undefined;
  onDidUpdate: vscode.Event<vscode.TextDocument>;
}

/** Gives a list of rows to a VS Code tree view. */
class PanelTree implements vscode.TreeDataProvider<PanelNode> {
  private roots: PanelNode[] = [];
  private readonly changes = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changes.event;

  show(roots: PanelNode[]): void {
    this.roots = roots;
    this.changes.fire();
  }

  getTreeItem(node: PanelNode): vscode.TreeItem {
    return node.row;
  }

  getChildren(node?: PanelNode): PanelNode[] {
    if (!node) {
      return this.roots;
    }
    return typeof node.children === "function" ? node.children() : node.children;
  }
}

/** The "Open file" section: the issues of the file in the editor, kept in step with every keystroke. */
class OpenFileSection implements vscode.Disposable {
  private readonly tree = new PanelTree();
  private readonly view = vscode.window.createTreeView("humanreadable.file", { treeDataProvider: this.tree });

  constructor(private readonly source: IssueSource, private readonly overview: OverviewView) {}

  update(): void {
    const document = vscode.window.activeTextEditor?.document;
    const score = document ? this.source.scoreOf(document) : undefined;
    if (!document || score === undefined) {
      this.view.description = undefined;
      this.view.message = "Open a supported file to see its issues.";
      this.tree.show([]);
      this.overview.update({ openFile: undefined });
      return;
    }
    const issues = this.source.issuesOf(document);
    const name = path.basename(document.fileName);
    this.view.description = `${name} · ${score}/100`;
    this.view.message = issues.length === 0 ? "No issue in this file." : undefined;
    this.tree.show(issuesByRule(document.uri, issues, true));
    this.overview.update({ openFile: { name, score, issueCount: issues.length } });
  }

  dispose(): void {
    this.view.dispose();
  }
}

type SectionContent = (view: vscode.TreeView<PanelNode>) => Promise<PanelNode[]>;

/**
 * A section that reads the whole project: it is filled only while visible, and filled again
 * after files are saved, created or deleted. The work itself runs in the worker thread.
 */
class ProjectWideSection implements vscode.Disposable {
  private readonly tree = new PanelTree();
  private readonly view: vscode.TreeView<PanelNode>;
  private readonly visibility: vscode.Disposable;
  private outdated = true;
  private running = false;

  constructor(
    private readonly viewId: string,
    private readonly content: SectionContent,
    private readonly alwaysNeeded = false,
    private readonly onFailure: () => void = () => undefined,
  ) {
    this.view = vscode.window.createTreeView(viewId, { treeDataProvider: this.tree });
    this.visibility = this.view.onDidChangeVisibility(() => this.refreshIfNeeded());
  }

  markOutdated(): void {
    this.outdated = true;
    this.refreshIfNeeded();
  }

  /** The project section also feeds the overview, so it is kept up to date even when collapsed. */
  private refreshIfNeeded(): void {
    if (this.outdated && (this.view.visible || this.alwaysNeeded) && !this.running) {
      void this.refresh();
    }
  }

  private async refresh(): Promise<void> {
    this.running = true;
    this.outdated = false;
    await vscode.window.withProgress({ location: { viewId: this.viewId } }, async () => {
      try {
        this.tree.show(await this.content(this.view));
      } catch (error) {
        this.view.message = `HumanReadable could not read the project: ${error instanceof Error ? error.message : String(error)}`;
        this.onFailure();
      }
    });
    this.running = false;
    // A save during the analysis asked for fresher results.
    this.refreshIfNeeded();
  }

  dispose(): void {
    this.visibility.dispose();
    this.view.dispose();
  }
}

/** Paths compared the way the file system does: Windows ignores the case of letters. */
function pathKey(fileName: string): string {
  const normalized = path.normalize(fileName);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function issueCountsByRule(files: readonly FileReport[]): { title: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const issue of files.flatMap((file) => file.issues)) {
    counts.set(ruleTitle(issue), (counts.get(ruleTitle(issue)) ?? 0) + 1);
  }
  return [...counts].map(([title, count]) => ({ title, count })).sort((first, second) => second.count - first.count);
}

/** The HumanReadable side panel: overview, open file, project and cleanup, in the activity bar. */
export class SidePanel implements vscode.Disposable {
  private readonly overview = new OverviewView();
  private readonly openFile: OpenFileSection;
  private readonly project: ProjectWideSection;
  private readonly cleanup: ProjectWideSection;
  private readonly subscriptions: vscode.Disposable[];
  private saveTimer?: ReturnType<typeof setTimeout>;
  private changedOnly = false;

  constructor(source: IssueSource, private readonly analyzer: ProjectAnalyzer, private readonly userSettings: () => AnalyzeOptions) {
    this.openFile = new OpenFileSection(source, this.overview);
    this.project = new ProjectWideSection("humanreadable.project", (view) => this.projectContent(view), true, () =>
      this.overview.update({ projectStatus: "analysis failed, see below" }),
    );
    this.cleanup = new ProjectWideSection("humanreadable.cleanup", (view) => this.cleanupContent(view));
    const projectChanged = (): void => this.scheduleProjectRefresh();
    this.subscriptions = [
      vscode.window.registerWebviewViewProvider("humanreadable.overview", this.overview),
      source.onDidUpdate(() => this.openFile.update()),
      vscode.window.onDidChangeActiveTextEditor(() => this.openFile.update()),
      vscode.workspace.onDidSaveTextDocument(projectChanged),
      vscode.workspace.onDidCreateFiles(projectChanged),
      vscode.workspace.onDidDeleteFiles(projectChanged),
      vscode.workspace.onDidRenameFiles(projectChanged),
    ];
    void vscode.commands.executeCommand("setContext", CHANGED_ONLY_CONTEXT, false);
    this.openFile.update();
  }

  /** Reads everything again, e.g. after a setting changed or HumanReadable made a commit. */
  refresh(): void {
    this.openFile.update();
    this.project.markOutdated();
    this.cleanup.markOutdated();
  }

  /** Shows the whole project, or only the files changed since the last commit (what an AI agent just wrote). */
  showChangedOnly(changedOnly: boolean): void {
    this.changedOnly = changedOnly;
    void vscode.commands.executeCommand("setContext", CHANGED_ONLY_CONTEXT, changedOnly);
    this.overview.update({ changedOnly, project: undefined });
    this.project.markOutdated();
  }

  private async projectContent(view: vscode.TreeView<PanelNode>): Promise<PanelNode[]> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      view.description = undefined;
      view.message = "Open a folder to see the project score.";
      return [];
    }
    const root = folder.uri.fsPath;
    const { fileNames, options } = await listWorkspaceFiles(folder, this.userSettings());
    const report = await this.analyzer.analyze(root, fileNames, options, (done, total) =>
      this.overview.update({ projectStatus: `${done} of ${total} files…` }),
    );
    const files = this.changedOnly ? await this.onlyChanged(root, report.files) : report.files;
    const score = projectScore(files);
    view.description = `${score}/100`;
    view.message = this.summary(report, files);
    this.overview.update({
      projectStatus: undefined,
      project: { score, fileCount: files.length, issueTotal: report.issueTotal, skippedCount: report.skipped.length, ruleCounts: issueCountsByRule(files) },
    });
    return projectNodes(root, files);
  }

  private async onlyChanged(root: string, files: readonly FileReport[]): Promise<FileReport[]> {
    const changed = new Set((await changedFiles(root)).map(pathKey));
    return files.filter((file) => changed.has(pathKey(file.fileName)));
  }

  private summary(report: ProjectReport, files: readonly FileReport[]): string {
    const issueCount = files.reduce((sum, file) => sum + file.issues.length, 0);
    const scope = this.changedOnly ? `${files.length} files changed since the last commit` : `${files.length} files checked`;
    const skipped = report.skipped.length > 0 ? ` ${report.skipped.length} generated, minified or very large files left out.` : "";
    return `${scope}, ${issueCount} issues.${skipped}`;
  }

  private async cleanupContent(view: vscode.TreeView<PanelNode>): Promise<PanelNode[]> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      view.message = "Open a folder to look for unused code.";
      return [];
    }
    const root = folder.uri.fsPath;
    const { fileNames } = await listWorkspaceFiles(folder, {});
    const plan = await this.analyzer.planCleanup(root, fileNames);
    view.message = plan.length === 0 ? "Nothing to clean: every file and function is used." : undefined;
    return cleanupNodes(root, plan);
  }

  private scheduleProjectRefresh(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.project.markOutdated();
      this.cleanup.markOutdated();
    }, SAVE_REFRESH_DELAY_MS);
  }

  dispose(): void {
    clearTimeout(this.saveTimer);
    this.subscriptions.forEach((subscription) => subscription.dispose());
    this.openFile.dispose();
    this.project.dispose();
    this.cleanup.dispose();
  }
}

/** The wrench button of an issue in the panel: applies its fix, with a preview first for structural fixes. */
export async function fixIssueFromPanel(node?: PanelNode): Promise<void> {
  const target = node?.fixTarget;
  const fix = target?.issue.fix;
  if (!target || !fix) {
    return;
  }
  const edit = new vscode.WorkspaceEdit();
  const metadata: vscode.WorkspaceEditEntryMetadata = { label: fix.title, needsConfirmation: fix.safety === "structural" };
  for (const change of fix.edits) {
    const range = new vscode.Range(change.start.row, change.start.column, change.end.row, change.end.column);
    edit.replace(target.uri, range, change.newText, metadata);
  }
  await vscode.workspace.applyEdit(edit);
}

/** "Fix the project": every safe fix of every file, in one git commit that `git revert` undoes. */
export async function fixProject(analyzer: ProjectAnalyzer, userSettings: AnalyzeOptions): Promise<boolean> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    void vscode.window.showInformationMessage("HumanReadable: open a folder to fix it.");
    return false;
  }
  if (vscode.workspace.textDocuments.some((document) => document.isDirty)) {
    void vscode.window.showWarningMessage("HumanReadable: save your files first, so the fixes do not mix with unsaved work.");
    return false;
  }
  const apply = "Fix in one git commit";
  const choice = await vscode.window.showWarningMessage(
    "Apply every safe fix of the project? Everything goes into one git commit, which `git revert` undoes.",
    { modal: true },
    apply,
  );
  if (choice !== apply) {
    return false;
  }
  const applied = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: "HumanReadable: fixing the project…" },
    async () => {
      const { fileNames, options } = await listWorkspaceFiles(folder, userSettings);
      return analyzer.fixProject(folder.uri.fsPath, fileNames, options);
    },
  );
  const fixTotal = applied.fixedFiles.reduce((sum, file) => sum + file.applied.length, 0);
  const message = applied.refused
    ? `nothing was changed: ${applied.refused}.`
    : `${fixTotal} safe fixes in ${applied.fixedFiles.length} files, in commit ${applied.commit} (undo: git revert ${applied.commit}).`;
  void vscode.window.showInformationMessage(`HumanReadable: ${message}`);
  return !applied.refused;
}
