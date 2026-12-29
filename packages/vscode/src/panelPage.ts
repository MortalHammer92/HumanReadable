// The web page of the side panel: loads media/panel.js and passes messages in both directions.
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import type { CleanupView, FileView, ProjectView } from "./panelState";

// Size of the random token that lets only our own script run in the page.
const NONCE_BYTES = 16;

export type PanelTab = "file" | "project" | "cleanup";

/** Everything the page draws. A missing part is shown as "not ready yet". */
export interface PanelState {
  file?: FileView;
  project?: ProjectView;
  projectStatus?: { done?: number; total?: number; failure?: string };
  cleanup?: CleanupView;
  cleanupStatus?: { failure?: string };
  changedOnly: boolean;
  /** Whether the AI agents of this project are told where the diagnosis is. */
  agentsConnected?: boolean;
  /** Names of the agents that check each of their changes. */
  checkedBy?: string[];
  /** Whether Claude Code is installed, and so can take the issues over. */
  hasClaude: boolean;
  /** Set while Claude Code works in its terminal: what it was given, and how many issues there were then. */
  claude?: { scope: "file" | "project"; subject: string; issuesAtStart: number };
  /** The result of the last fix, shown until the next change. */
  done?: { text: string; canUndo: boolean };
}

/** VS Code drops undefined parts from messages, so they are sent as null to clear what the page shows. */
function messageFor(change: Partial<PanelState>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(change).map(([part, content]) => [part, content ?? null]));
}

/** What the user can do in the page. */
export type PanelRequest =
  | { type: "ready" | "tab"; tab: PanelTab }
  | { type: "fixFile" | "fixProject" | "undo" | "clean" | "scanCleanup" | "showClaude" }
  | { type: "connectAgents"; connected: boolean }
  | { type: "leaveOut" | "protect"; folder: string }
  | { type: "acceptLanguages" }
  | { type: "fixIssue"; position: number; version: number }
  | { type: "openIssue"; line: number }
  | { type: "openFile"; path: string; line?: number }
  | { type: "scope"; changedOnly: boolean }
  | { type: "copyForAI" | "giveToClaude"; scope: "file" | "project" };

export class PanelPage implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private state: PanelState = { changedOnly: false, hasClaude: false };

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly onRequest: (request: PanelRequest) => void,
    private readonly onShown: () => void,
  ) {}

  get isVisible(): boolean {
    return this.view?.visible ?? false;
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const media = vscode.Uri.joinPath(this.extensionUri, "media");
    view.webview.options = { enableScripts: true, localResourceRoots: [media] };
    view.webview.html = this.html(view.webview, media);
    view.webview.onDidReceiveMessage((request: PanelRequest) => {
      if (request.type === "ready") {
        void view.webview.postMessage(messageFor(this.state));
      }
      this.onRequest(request);
    });
    view.onDidChangeVisibility(() => {
      if (view.visible) {
        // VS Code drops the messages sent to a hidden page: give it the latest state again.
        void view.webview.postMessage(messageFor(this.state));
        this.onShown();
      }
    });
    view.onDidDispose(() => (this.view = undefined));
  }

  /** Changes a part of what is shown. A part set to undefined goes back to "not ready yet". */
  update(change: Partial<PanelState>): void {
    this.state = { ...this.state, ...change };
    void this.view?.webview.postMessage(messageFor(change));
  }

  private html(webview: vscode.Webview, media: vscode.Uri): string {
    const nonce = randomBytes(NONCE_BYTES).toString("hex");
    const address = (name: string): vscode.Uri => webview.asWebviewUri(vscode.Uri.joinPath(media, name));
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${address("panel.css")}"></head>
<body><main id="page"></main><script nonce="${nonce}" src="${address("panel.js")}"></script></body></html>`;
  }
}
