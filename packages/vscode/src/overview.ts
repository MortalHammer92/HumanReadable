// The top of the side panel: two score rings, one bar per rule and the main buttons.
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";

// Size of the random token that lets only our own script run in the page.
const NONCE_BYTES = 16;

/** Everything the overview shows. Undefined parts are shown as "not analyzed yet". */
export interface OverviewState {
  openFile?: { name: string; score: number; issueCount: number };
  project?: { score: number; fileCount: number; issueTotal: number; skippedCount: number; ruleCounts: { title: string; count: number }[] };
  /** What the project analysis is doing, until its first result. */
  projectStatus?: string;
  changedOnly: boolean;
}

// The page may only ask for these commands.
const ALLOWED_COMMANDS = new Set([
  "humanreadable.fixFile",
  "humanreadable.fixProject",
  "humanreadable.cleanProject",
  "humanreadable.showReport",
  "humanreadable.showChangedFiles",
  "humanreadable.showAllFiles",
]);

const STYLE = `
  body { padding: 4px 8px 10px; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); }
  .rings { display: flex; gap: 10px; }
  .ring { flex: 1; text-align: center; }
  .ring svg { width: 84px; height: 84px; }
  .track { stroke: var(--vscode-editorWidget-border, rgba(128,128,128,.3)); }
  .good { stroke: var(--vscode-charts-green); } .fair { stroke: var(--vscode-charts-yellow); } .poor { stroke: var(--vscode-charts-red); }
  .number { font-size: 20px; font-weight: 600; fill: var(--vscode-foreground); }
  .caption { font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 2px; }
  h3 { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--vscode-descriptionForeground); margin: 14px 0 6px; font-weight: 600; }
  .bar { display: grid; grid-template-columns: 1fr 36px; gap: 2px 8px; align-items: center; margin: 3px 0; font-size: 12px; }
  .bar .fill { grid-column: 1 / 3; height: 4px; border-radius: 2px; background: var(--vscode-charts-orange); }
  .bar .count { text-align: right; color: var(--vscode-descriptionForeground); }
  .buttons { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 12px; }
  button { padding: 5px 6px; border: none; border-radius: 2px; cursor: pointer; color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); font-family: inherit; }
  button:hover { background: var(--vscode-button-secondaryHoverBackground); }
  button.main { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
  button.main:hover { background: var(--vscode-button-hoverBackground); }
  label { display: flex; gap: 6px; align-items: center; margin-top: 10px; font-size: 12px; cursor: pointer; }
  .muted { color: var(--vscode-descriptionForeground); font-size: 12px; }
`;

const BODY = `
  <div class="rings">
    <div class="ring" id="file-ring"></div>
    <div class="ring" id="project-ring"></div>
  </div>
  <label><input type="checkbox" id="changed-only"> Only files changed since the last commit</label>
  <div class="buttons">
    <button class="main" data-command="humanreadable.fixFile" title="Apply every safe fix to the open file">Fix this file</button>
    <button data-command="humanreadable.fixProject" title="Apply every safe fix to the project, in one git commit">Fix the project</button>
    <button data-command="humanreadable.cleanProject" title="Remove unused files and functions, in one git commit">Clean up</button>
    <button data-command="humanreadable.showReport" title="Open the detailed report">Full report</button>
  </div>
  <h3>Issues by rule</h3>
  <div id="bars" class="muted">Analyzing the project…</div>
`;

// Builds every part with textContent: file names come from the user's project and are never read as HTML.
const SCRIPT = `
  const vscode = acquireVsCodeApi();
  const SVG = "http://www.w3.org/2000/svg";
  const CIRCUMFERENCE = 2 * Math.PI * 34;
  function element(tag, attributes, text) {
    const created = tag === "div" || tag === "span" ? document.createElement(tag) : document.createElementNS(SVG, tag);
    for (const [name, content] of Object.entries(attributes)) created.setAttribute(name, content);
    if (text !== undefined) created.textContent = text;
    return created;
  }
  function ring(target, score, caption) {
    const svg = element("svg", { viewBox: "0 0 84 84" });
    svg.append(element("circle", { cx: 42, cy: 42, r: 34, fill: "none", "stroke-width": 8, class: "track" }));
    if (score !== undefined) {
      const level = score >= 90 ? "good" : score >= 70 ? "fair" : "poor";
      svg.append(element("circle", { cx: 42, cy: 42, r: 34, fill: "none", "stroke-width": 8, class: level, "stroke-linecap": "round",
        "stroke-dasharray": CIRCUMFERENCE, "stroke-dashoffset": CIRCUMFERENCE * (1 - score / 100), transform: "rotate(-90 42 42)" }));
    }
    svg.append(element("text", { x: 42, y: 49, "text-anchor": "middle", class: "number" }, score === undefined ? "–" : String(score)));
    target.replaceChildren(svg, element("div", { class: "caption" }, caption));
  }
  function bars(project, status) {
    const target = document.getElementById("bars");
    if (!project) { target.className = "muted"; target.textContent = status ? "Project: " + status : "Analyzing the project…"; return; }
    const counts = project.ruleCounts.filter((rule) => rule.count > 0);
    if (counts.length === 0) { target.className = "muted"; target.textContent = "No issue: every file is clean."; return; }
    const highest = Math.max(...counts.map((rule) => rule.count));
    target.className = "";
    target.replaceChildren(...counts.map((rule) => {
      const row = element("div", { class: "bar" });
      const fill = element("div", { class: "fill" });
      fill.style.width = Math.max(4, Math.round((rule.count / highest) * 100)) + "%";
      row.append(element("span", {}, rule.title), element("span", { class: "count" }, String(rule.count)), fill);
      return row;
    }));
  }
  window.addEventListener("message", ({ data: state }) => {
    const file = state.openFile;
    ring(document.getElementById("file-ring"), file?.score, file ? file.name + " · " + file.issueCount + (file.issueCount === 1 ? " issue" : " issues") : "No file open");
    const project = state.project;
    const scope = state.changedOnly ? "Changed files" : "Project";
    const skipped = project && project.skippedCount > 0 ? " · " + project.skippedCount + " left out" : "";
    ring(document.getElementById("project-ring"), project?.score, project ? scope + " · " + project.fileCount + " files" + skipped : scope + " · " + (state.projectStatus || "analyzing…"));
    document.getElementById("changed-only").checked = state.changedOnly;
    bars(project, state.projectStatus);
  });
  document.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-command]");
    if (button) vscode.postMessage({ command: button.dataset.command });
  });
  document.getElementById("changed-only").addEventListener("change", (event) => {
    vscode.postMessage({ command: event.target.checked ? "humanreadable.showChangedFiles" : "humanreadable.showAllFiles" });
  });
  vscode.postMessage({ ready: true });
`;

/** The overview at the top of the panel. It keeps the last state so a page opened later shows it at once. */
export class OverviewView implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private state: OverviewState = { changedOnly: false };

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true };
    const nonce = randomBytes(NONCE_BYTES).toString("hex");
    view.webview.html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>${STYLE}</style></head><body>${BODY}<script nonce="${nonce}">${SCRIPT}</script></body></html>`;
    view.webview.onDidReceiveMessage((message: { command?: string; ready?: boolean }) => {
      if (message.ready) {
        void view.webview.postMessage(this.state);
      } else if (message.command && ALLOWED_COMMANDS.has(message.command)) {
        void vscode.commands.executeCommand(message.command);
      }
    });
    view.onDidDispose(() => (this.view = undefined));
  }

  update(change: Partial<OverviewState>): void {
    this.state = { ...this.state, ...change };
    void this.view?.webview.postMessage(this.state);
  }
}
