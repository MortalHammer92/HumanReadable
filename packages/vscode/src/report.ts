import { randomBytes } from "node:crypto";
import * as path from "node:path";
import * as vscode from "vscode";
import {
  analyzeProject,
  configToAnalyzeOptions,
  findConfig,
  isIgnored,
  LANGUAGES,
  languageFromFileName,
  mergeAnalyzeOptions,
  type AnalyzeOptions,
  type ProjectReport,
  type SourceFile,
} from "@humanreadable/core";

// Size of the random token that lets only our own script run in the report page.
const NONCE_BYTES = 16;
// Folders that hold installed or generated code, not code written for the project.
const EXCLUDED_FOLDERS = "**/{node_modules,dist,build,out,coverage,vendor,.git,.venv,venv,__pycache__}/**";

function supportedFilesPattern(): string {
  const extensions = LANGUAGES.flatMap((language) => language.extensions.map((extension) => extension.slice(1)));
  return `**/*.{${[...new Set(extensions)].join(",")}}`;
}

/** Reads every supported file of one workspace folder, and the folder's .humanreadable.json. */
export async function loadWorkspaceFiles(
  folder: vscode.WorkspaceFolder,
  userSettings: AnalyzeOptions,
): Promise<{ files: SourceFile[]; options: AnalyzeOptions }> {
  const config = await findConfig(folder.uri.fsPath);
  const options = mergeAnalyzeOptions(userSettings, config ? configToAnalyzeOptions(config.config) : {});
  const pattern = new vscode.RelativePattern(folder, supportedFilesPattern());
  const files: SourceFile[] = [];
  for (const uri of await vscode.workspace.findFiles(pattern, EXCLUDED_FOLDERS)) {
    const language = languageFromFileName(uri.fsPath);
    if (!language || (config && isIgnored(uri.fsPath, config.directory, config.config.ignore ?? []))) {
      continue;
    }
    const bytes = await vscode.workspace.fs.readFile(uri);
    files.push({ fileName: uri.fsPath, source: Buffer.from(bytes).toString("utf8"), language });
  }
  return { files, options };
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

/** The report page: the project score, then the files with issues, worst first. */
function reportHtml(report: ProjectReport, root: string, nonce: string): string {
  const rows = report.files
    .filter((file) => file.issues.length > 0)
    .sort((first, second) => first.score - second.score)
    .map((file) => {
      const issues = file.issues
        .map(
          (issue) =>
            `<li><a href="#" data-file="${escapeHtml(file.fileName)}" data-line="${issue.start.row}">` +
            `line ${issue.start.row + 1}</a> <code>${issue.ruleId}</code> ${escapeHtml(issue.message)}</li>`,
        )
        .join("");
      return (
        `<details><summary><b>${file.score}/100</b> ${escapeHtml(path.relative(root, file.fileName))} ` +
        `(${file.issues.length})</summary><ul>${issues}</ul></details>`
      );
    })
    .join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 0 16px; }
  .score { font-size: 2.4em; font-weight: bold; margin: 12px 0 0; }
  details { border-bottom: 1px solid var(--vscode-panel-border); padding: 6px 0; }
  summary { cursor: pointer; } li { margin: 4px 0; } a { color: var(--vscode-textLink-foreground); }
</style></head><body>
<p class="score">${report.score}/100</p>
<p>${report.files.length} files checked, ${report.issueTotal} issues. Files to look at first:</p>
${rows || "<p>Every file is clean.</p>"}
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

/** Analyzes the whole workspace and shows the report in a panel next to the editor. */
export async function showProjectReport(userSettings: AnalyzeOptions): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    void vscode.window.showInformationMessage("HumanReadable: open a folder to get a project report.");
    return;
  }
  const report = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: "HumanReadable: analyzing the project…" },
    async () => {
      const { files, options } = await loadWorkspaceFiles(folder, userSettings);
      return analyzeProject(files, options);
    },
  );
  const panel = vscode.window.createWebviewPanel("humanreadableReport", "HumanReadable report", vscode.ViewColumn.Beside, {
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
