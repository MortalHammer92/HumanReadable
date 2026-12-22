import * as path from "node:path";
import * as vscode from "vscode";
import type { AnalyzeOptions, CleanupItem, Confidence, FileReport, Issue, ProjectReport } from "@humanreadable/core";
import type { ProjectAnalyzer } from "./projectAnalyzer";
import { listWorkspaceFiles } from "./report";

// Waiting a little after a save lets several quick saves start only one project analysis.
const SAVE_REFRESH_DELAY_MS = 1500;

const RULE_TITLES: Record<string, string> = {
  HR001: "Long functions",
  HR002: "Deep nesting",
  HR003: "Vague names",
  HR004: "Magic numbers",
  HR005: "Comments that repeat the code",
  HR101: "Naming style",
  HR102: "Names in two languages",
  HR103: "Duplicate code",
  HR104: "Repeated HTML",
};

const CONFIDENCE_LABELS: Record<Confidence, string> = {
  safe: "Safe to remove",
  probable: "Probably unused",
  check: "To check",
};

const CLEANUP_ICONS: Record<CleanupItem["kind"], string> = {
  file: "file",
  function: "symbol-method",
  data: "database",
  duplicate: "copy",
};

/** One row of the side panel, with the rows shown under it. */
export interface PanelNode {
  row: vscode.TreeItem;
  children: PanelNode[];
  /** Set on issues that the panel can fix with one click. */
  fixTarget?: { uri: vscode.Uri; issue: Issue };
}

/** What the "Open file" section needs from the diagnostics: the issues and score of each analyzed file. */
export interface IssueSource {
  issuesOf(document: vscode.TextDocument): readonly Issue[];
  scoreOf(document: vscode.TextDocument): number | undefined;
  onDidUpdate: vscode.Event<vscode.TextDocument>;
}

function openAt(uri: vscode.Uri, row: number): vscode.Command {
  return { title: "Open", command: "vscode.open", arguments: [uri, { selection: new vscode.Range(row, 0, row, 0) }] };
}

function issueIcon(issue: Issue): vscode.ThemeIcon {
  return issue.severity === "warning"
    ? new vscode.ThemeIcon("warning", new vscode.ThemeColor("problemsWarningIcon.foreground"))
    : new vscode.ThemeIcon("info", new vscode.ThemeColor("problemsInfoIcon.foreground"));
}

function issueNode(uri: vscode.Uri, issue: Issue, fixable: boolean): PanelNode {
  const row = new vscode.TreeItem(issue.message, vscode.TreeItemCollapsibleState.None);
  row.description = `line ${issue.start.row + 1}`;
  row.tooltip = `${issue.ruleId} ${issue.ruleName}: ${issue.message}${issue.fix ? `\nFix: ${issue.fix.title}` : ""}`;
  row.iconPath = issueIcon(issue);
  row.command = openAt(uri, issue.start.row);
  // Only issues of the open file get a fix button: their positions match what is in the editor.
  row.contextValue = fixable && issue.fix ? "fixableIssue" : "issue";
  return { row, children: [], fixTarget: fixable ? { uri, issue } : undefined };
}

function groupNode(label: string, children: PanelNode[], state = vscode.TreeItemCollapsibleState.Expanded): PanelNode {
  const row = new vscode.TreeItem(label, state);
  row.description = String(children.length);
  return { row, children };
}

/** The issues of one file, in one group per rule. */
function issuesByRule(uri: vscode.Uri, issues: readonly Issue[], fixable: boolean): PanelNode[] {
  const groups = new Map<string, Issue[]>();
  for (const issue of issues) {
    groups.set(issue.ruleId, [...(groups.get(issue.ruleId) ?? []), issue]);
  }
  return [...groups.entries()]
    .sort(([firstRule], [secondRule]) => firstRule.localeCompare(secondRule))
    .map(([ruleId, ruleIssues]) =>
      groupNode(RULE_TITLES[ruleId] ?? ruleIssues[0].ruleName, ruleIssues.map((issue) => issueNode(uri, issue, fixable))),
    );
}

function folderLabel(root: string, fileName: string): string {
  return path.relative(root, path.dirname(fileName)) || ".";
}

function projectFileNode(root: string, file: FileReport): PanelNode {
  const uri = vscode.Uri.file(file.fileName);
  const row = new vscode.TreeItem(uri, vscode.TreeItemCollapsibleState.Collapsed);
  row.description = `${file.score}/100 · ${folderLabel(root, file.fileName)}`;
  row.iconPath = vscode.ThemeIcon.File;
  return { row, children: issuesByRule(uri, file.issues, false) };
}

function cleanupNode(root: string, entry: CleanupItem): PanelNode {
  const uri = vscode.Uri.file(entry.fileName);
  const row = new vscode.TreeItem(entry.name ?? path.basename(entry.fileName));
  row.description = entry.name
    ? `${path.relative(root, entry.fileName)}${entry.line ? `:${entry.line}` : ""}`
    : folderLabel(root, entry.fileName);
  row.tooltip = entry.reason;
  row.iconPath = new vscode.ThemeIcon(CLEANUP_ICONS[entry.kind]);
  // Cleanup lines are counted from 1, editor rows from 0.
  row.command = openAt(uri, entry.line ? entry.line - 1 : 0);
  return { row, children: [] };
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
    return node ? node.children : this.roots;
  }
}

/** The "Open file" section: the issues of the file in the editor, kept in step with every keystroke. */
class OpenFileSection implements vscode.Disposable {
  private readonly tree = new PanelTree();
  private readonly view = vscode.window.createTreeView("humanreadable.file", { treeDataProvider: this.tree });

  constructor(private readonly source: IssueSource) {}

  update(): void {
    const document = vscode.window.activeTextEditor?.document;
    const score = document ? this.source.scoreOf(document) : undefined;
    if (!document || score === undefined) {
      this.view.description = undefined;
      this.view.message = "Open a supported file to see its issues.";
      this.tree.show([]);
      return;
    }
    const issues = this.source.issuesOf(document);
    this.view.description = `${path.basename(document.fileName)} · ${score}/100`;
    this.view.message = issues.length === 0 ? "No issue in this file." : undefined;
    this.tree.show(issuesByRule(document.uri, issues, true));
  }

  dispose(): void {
    this.view.dispose();
  }
}

type SectionContent = (view: vscode.TreeView<PanelNode>) => Promise<PanelNode[]>;

/**
 * A section that reads the whole project, which takes time: it is filled only while visible,
 * and filled again after files are saved, created or deleted.
 */
class ProjectWideSection implements vscode.Disposable {
  private readonly tree = new PanelTree();
  private readonly view: vscode.TreeView<PanelNode>;
  private readonly visibility: vscode.Disposable;
  private outdated = true;
  private running = false;

  constructor(private readonly viewId: string, private readonly content: SectionContent) {
    this.view = vscode.window.createTreeView(viewId, { treeDataProvider: this.tree });
    this.visibility = this.view.onDidChangeVisibility(() => this.refreshIfNeeded());
  }

  markOutdated(): void {
    this.outdated = true;
    this.refreshIfNeeded();
  }

  private refreshIfNeeded(): void {
    if (this.outdated && this.view.visible && !this.running) {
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
        this.view.message = `HumanReadable could not read the project: ${String(error)}`;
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

function projectSummary(report: ProjectReport): string {
  const skipped = report.skipped.length > 0 ? ` ${report.skipped.length} generated, minified or very large files left out.` : "";
  return report.issueTotal === 0
    ? `${report.files.length} files checked: every file is clean.${skipped}`
    : `${report.files.length} files checked, ${report.issueTotal} issues.${skipped}`;
}

async function projectContent(
  view: vscode.TreeView<PanelNode>,
  analyzer: ProjectAnalyzer,
  userSettings: () => AnalyzeOptions,
): Promise<PanelNode[]> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    view.description = undefined;
    view.message = "Open a folder to see the project score.";
    return [];
  }
  const { fileNames, options } = await listWorkspaceFiles(folder, userSettings());
  const report = await analyzer.analyze(fileNames, options);
  view.description = `${report.score}/100`;
  view.message = projectSummary(report);
  return report.files
    .filter((file) => file.issues.length > 0)
    .sort((first, second) => first.score - second.score)
    .map((file) => projectFileNode(folder.uri.fsPath, file));
}

async function cleanupContent(view: vscode.TreeView<PanelNode>, analyzer: ProjectAnalyzer): Promise<PanelNode[]> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    view.message = "Open a folder to look for unused code.";
    return [];
  }
  const root = folder.uri.fsPath;
  const { fileNames } = await listWorkspaceFiles(folder, {});
  const plan = await analyzer.planCleanup(root, fileNames);
  view.message = plan.length === 0 ? "Nothing to clean: every file and function is used." : undefined;
  return (["safe", "probable", "check"] as const)
    .map((confidence) => ({ confidence, entries: plan.filter((entry) => entry.confidence === confidence) }))
    .filter((section) => section.entries.length > 0)
    .map((section) =>
      groupNode(
        CONFIDENCE_LABELS[section.confidence],
        section.entries.map((entry) => cleanupNode(root, entry)),
        section.confidence === "safe" ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed,
      ),
    );
}

/** The HumanReadable side panel: open file, project and cleanup, in the activity bar. */
export class SidePanel implements vscode.Disposable {
  private readonly openFile: OpenFileSection;
  private readonly project: ProjectWideSection;
  private readonly cleanup: ProjectWideSection;
  private readonly subscriptions: vscode.Disposable[];
  private saveTimer?: ReturnType<typeof setTimeout>;

  constructor(source: IssueSource, analyzer: ProjectAnalyzer, userSettings: () => AnalyzeOptions) {
    this.openFile = new OpenFileSection(source);
    this.project = new ProjectWideSection("humanreadable.project", (view) => projectContent(view, analyzer, userSettings));
    this.cleanup = new ProjectWideSection("humanreadable.cleanup", (view) => cleanupContent(view, analyzer));
    const projectChanged = (): void => this.scheduleProjectRefresh();
    this.subscriptions = [
      source.onDidUpdate(() => this.openFile.update()),
      vscode.window.onDidChangeActiveTextEditor(() => this.openFile.update()),
      vscode.workspace.onDidSaveTextDocument(projectChanged),
      vscode.workspace.onDidCreateFiles(projectChanged),
      vscode.workspace.onDidDeleteFiles(projectChanged),
      vscode.workspace.onDidRenameFiles(projectChanged),
    ];
    this.openFile.update();
  }

  /** Reads everything again, e.g. after a setting changed or the cleanup made a commit. */
  refresh(): void {
    this.openFile.update();
    this.project.markOutdated();
    this.cleanup.markOutdated();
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
