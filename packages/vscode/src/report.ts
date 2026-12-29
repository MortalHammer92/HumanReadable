import { randomBytes } from "node:crypto";
import * as path from "node:path";
import * as vscode from "vscode";
import {
  configToAnalyzeOptions,
  findConfig,
  IGNORED_DIRECTORIES,
  isIgnored,
  LANGUAGES,
  languageFromFileName,
  mergeAnalyzeOptions,
  type AnalyzeOptions,
  type ProjectReport,
  type SourceFile,
} from "@humanreadable/core";
import { translate, translateMessage } from "./language";
import type { ProjectAnalyzer } from "./projectAnalyzer";

// Size of the random token that lets only our own script run in the report page.
const NONCE_BYTES = 16;
// A page listing thousands of files would be slow to open and too long to read.
const MAX_REPORTED_FILES = 300;
// Folders that hold installed or generated code, not code written for the project.
const EXCLUDED_FOLDERS = `**/{${[...IGNORED_DIRECTORIES].join(",")}}/**`;

export function supportedFilesPattern(): string {
  const extensions = LANGUAGES.flatMap((language) => language.extensions.map((extension) => extension.slice(1)));
  return `**/*.{${[...new Set(extensions)].join(",")}}`;
}

/** Lists every supported file of one workspace folder that the folder's .humanreadable.json does not ignore. */
export async function listWorkspaceFiles(
  folder: vscode.WorkspaceFolder,
  userSettings: AnalyzeOptions,
): Promise<{ fileNames: string[]; options: AnalyzeOptions; settings: unknown; testCommand?: string }> {
  const config = await findConfig(folder.uri.fsPath);
  const options = mergeAnalyzeOptions(userSettings, config ? configToAnalyzeOptions(config) : {});
  const pattern = new vscode.RelativePattern(folder, supportedFilesPattern());
  const fileNames = (await vscode.workspace.findFiles(pattern, EXCLUDED_FOLDERS))
    .map((uri) => uri.fsPath)
    .filter((fileName) => !(config && isIgnored(fileName, config.directory, config.config.ignore ?? [])))
    .sort();
  // Protecting a file changes nothing to its score, and neither do the tests.
  const { protected: _notCounted, testCommand, ...projectSettings } = config?.config ?? {};
  return { fileNames, options, settings: [userSettings, projectSettings], testCommand };
}

/** Reads every supported file of one workspace folder, and the folder's .humanreadable.json. */
export async function loadWorkspaceFiles(
  folder: vscode.WorkspaceFolder,
  userSettings: AnalyzeOptions,
): Promise<{ files: SourceFile[]; options: AnalyzeOptions }> {
  const { fileNames, options } = await listWorkspaceFiles(folder, userSettings);
  const files: SourceFile[] = [];
  for (const fileName of fileNames) {
    const language = languageFromFileName(fileName);
    if (language) {
      const bytes = await vscode.workspace.fs.readFile(vscode.Uri.file(fileName));
      files.push({ fileName, source: Buffer.from(bytes).toString("utf8"), language });
    }
  }
  return { files, options };
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

function skippedNote(report: ProjectReport): string {
  return report.skipped.length > 0 ? ` ${translate("Generated, minified or very large files left out: {count}.", { count: report.skipped.length })}` : "";
}

/** One foldable row per file with issues, worst first. */
function fileRows(report: ProjectReport, root: string): string {
  const withIssues = report.files.filter((file) => file.issues.length > 0).sort((first, second) => first.score - second.score);
  const rows = withIssues
    .slice(0, MAX_REPORTED_FILES)
    .map((file) => {
      const issues = file.issues
        .map(
          (issue) =>
            `<li><a href="#" data-file="${escapeHtml(file.fileName)}" data-line="${issue.start.row}">` +
            `${escapeHtml(translate("Line {line}", { line: issue.start.row + 1 }))}</a> <code>${issue.ruleId}</code> ${escapeHtml(translateMessage(issue.message))}</li>`,
        )
        .join("");
      return (
        `<details><summary><b>${file.score}/100</b> ${escapeHtml(path.relative(root, file.fileName))} ` +
        `(${file.issues.length})</summary><ul>${issues}</ul></details>`
      );
    })
    .join("");
  const left = withIssues.length - MAX_REPORTED_FILES;
  return left > 0 ? `${rows}<p>${escapeHtml(translate("And {count} more.", { count: left }))}</p>` : rows;
}

/** The report page: the project score, then the files with issues, worst first. */
function reportHtml(report: ProjectReport, root: string, nonce: string): string {
  const rows = fileRows(report, root);
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 0 16px; }
  .score { font-size: 2.4em; font-weight: bold; margin: 12px 0 0; }
  details { border-bottom: 1px solid var(--vscode-panel-border); padding: 6px 0; }
  summary { cursor: pointer; } li { margin: 4px 0; } a { color: var(--vscode-textLink-foreground); }
</style></head><body>
<p class="score">${report.score}/100</p>
<p>${escapeHtml(translate("Files checked: {files}. Issues: {issues}.", { files: report.files.length, issues: report.issueTotal }))}${escapeHtml(skippedNote(report))} ${escapeHtml(translate("Files to look at first:"))}</p>
${rows || `<p>${escapeHtml(translate("Every file is clean."))}</p>`}
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-file]");
    if (link) {
      event.preventDefault();
      vscode.postMessage({ file: link.dataset.file, line: Number(link.dataset.line) });
    }
  });
</script></body></html>`;
}

/** Analyzes the whole workspace (in the worker, with its cache) and shows the report in a panel next to the editor. */
export async function showProjectReport(analyzer: ProjectAnalyzer, userSettings: AnalyzeOptions): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    void vscode.window.showInformationMessage(`HumanReadable: ${translate("open a folder to get a project report.")}`);
    return;
  }
  const report = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `HumanReadable: ${translate("analyzing the project…")}` },
    async () => {
      const { fileNames, options } = await listWorkspaceFiles(folder, userSettings);
      return analyzer.analyze(folder.uri.fsPath, fileNames, options);
    },
  );
  const panel = vscode.window.createWebviewPanel("humanreadableReport", translate("HumanReadable report"), vscode.ViewColumn.Beside, {
    enableScripts: true,
  });
  const nonce = randomBytes(NONCE_BYTES).toString("hex");
  panel.webview.html = reportHtml(report, folder.uri.fsPath, nonce);
  panel.webview.onDidReceiveMessage(async (message: { file: string; line: number }) => {
    const document = await vscode.workspace.openTextDocument(message.file);
    const position = new vscode.Position(message.line, 0);
    await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.One, selection: new vscode.Range(position, position) });
  });
}
