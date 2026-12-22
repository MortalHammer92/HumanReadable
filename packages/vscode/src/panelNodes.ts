// The rows of the side panel's lists: issues grouped by rule, files grouped by folder, cleanup items.
import * as path from "node:path";
import * as vscode from "vscode";
import { projectScore, type CleanupItem, type Confidence, type FileReport, type Issue } from "@humanreadable/core";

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
  /** A function when the rows are only built once the user opens this one: a project can have thousands. */
  children: PanelNode[] | (() => PanelNode[]);
  /** Set on issues that the panel can fix with one click. */
  fixTarget?: { uri: vscode.Uri; issue: Issue };
}

export function ruleTitle(issue: Issue): string {
  return RULE_TITLES[issue.ruleId] ?? issue.ruleName;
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
export function issuesByRule(uri: vscode.Uri, issues: readonly Issue[], fixable: boolean): PanelNode[] {
  const groups = new Map<string, Issue[]>();
  for (const issue of issues) {
    groups.set(issue.ruleId, [...(groups.get(issue.ruleId) ?? []), issue]);
  }
  return [...groups.entries()]
    .sort(([firstRule], [secondRule]) => firstRule.localeCompare(secondRule))
    .map(([, ruleIssues]) => groupNode(ruleTitle(ruleIssues[0]), ruleIssues.map((issue) => issueNode(uri, issue, fixable))));
}

/** A folder of the project tree: its subfolders and the files directly inside it. */
interface FolderContent {
  folders: Map<string, FolderContent>;
  files: FileReport[];
}

function emptyFolder(): FolderContent {
  return { folders: new Map(), files: [] };
}

function folderTree(root: string, files: readonly FileReport[]): FolderContent {
  const top = emptyFolder();
  for (const file of files) {
    let folder = top;
    for (const part of path.relative(root, path.dirname(file.fileName)).split(path.sep).filter(Boolean)) {
      const inside = folder.folders.get(part) ?? emptyFolder();
      folder.folders.set(part, inside);
      folder = inside;
    }
    folder.files.push(file);
  }
  return top;
}

function allFiles(folder: FolderContent): FileReport[] {
  return [...folder.files, ...[...folder.folders.values()].flatMap(allFiles)];
}

function fileNode(file: FileReport): PanelNode {
  const uri = vscode.Uri.file(file.fileName);
  const row = new vscode.TreeItem(uri, vscode.TreeItemCollapsibleState.Collapsed);
  row.description = `${file.score}/100`;
  row.iconPath = vscode.ThemeIcon.File;
  return { row, children: () => issuesByRule(uri, file.issues, false) };
}

function folderNode(label: string, folderPath: string, folder: FolderContent): PanelNode {
  // A folder holding a single folder and no file is shown as one row: "src/shop" instead of two levels.
  if (folder.files.length === 0 && folder.folders.size === 1) {
    const [[name, inside]] = [...folder.folders];
    return folderNode(`${label}/${name}`, path.join(folderPath, name), inside);
  }
  const files = allFiles(folder);
  const row = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Collapsed);
  row.resourceUri = vscode.Uri.file(folderPath);
  row.iconPath = vscode.ThemeIcon.Folder;
  const issueCount = files.reduce((sum, file) => sum + file.issues.length, 0);
  row.description = `${projectScore(files)}/100 · ${issueCount} ${issueCount === 1 ? "issue" : "issues"}`;
  return { row, children: () => folderChildren(folderPath, folder) };
}

/** The subfolders and files of a folder, the ones with the lowest score first. */
function folderChildren(folderPath: string, folder: FolderContent): PanelNode[] {
  const scored = [
    ...[...folder.folders].map(([name, inside]) => ({ score: projectScore(allFiles(inside)), node: folderNode(name, path.join(folderPath, name), inside) })),
    ...folder.files.map((file) => ({ score: file.score, node: fileNode(file) })),
  ];
  return scored.sort((first, second) => first.score - second.score).map(({ node }) => node);
}

/** The project's files that have issues, arranged by folder, worst first. */
export function projectNodes(root: string, files: readonly FileReport[]): PanelNode[] {
  return folderChildren(root, folderTree(root, files.filter((file) => file.issues.length > 0)));
}

function cleanupNode(root: string, entry: CleanupItem): PanelNode {
  const uri = vscode.Uri.file(entry.fileName);
  const row = new vscode.TreeItem(entry.name ?? path.basename(entry.fileName));
  row.description = entry.name
    ? `${path.relative(root, entry.fileName)}${entry.line ? `:${entry.line}` : ""}`
    : path.relative(root, path.dirname(entry.fileName)) || ".";
  row.tooltip = entry.reason;
  row.iconPath = new vscode.ThemeIcon(CLEANUP_ICONS[entry.kind]);
  // Cleanup lines are counted from 1, editor rows from 0.
  row.command = openAt(uri, entry.line ? entry.line - 1 : 0);
  return { row, children: [] };
}

/** The cleanup plan in three groups, from the safest to the least certain. */
export function cleanupNodes(root: string, plan: readonly CleanupItem[]): PanelNode[] {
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
