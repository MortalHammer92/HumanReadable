// The web page of the side panel: loads media/panel.js and passes messages in both directions.
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import type { ProjectGuide } from "@humanreadable/core";
import { currentLanguage, LANGUAGE_NAMES, TRANSLATIONS, translateTexts, type Language } from "./language";
import type { CleanupView, FileView, ProjectView } from "./panelState";
import type { ScorePoint } from "./projectHistory";

// Size of the random token that lets only our own script run in the page.
const NONCE_BYTES = 16;
// In this order: the last one draws the page with what the others define.
const SCRIPTS = ["language.js", "guide.js", "focus.js", "panel.js"];

export type PanelTab = "file" | "project" | "guide" | "cleanup";

/** What the project tab judges: everything, the files changed since the last commit, or what was added since the picture. */
export type ProjectScope = "all" | "changed" | "new";

/** Everything the page draws. A missing part is shown as "not ready yet". */
export interface PanelState {
  /** Version of the extension. */
  version?: string;
  /** When the project was read last, in milliseconds. */
  updatedAt?: number;
  tab?: PanelTab;
  file?: FileView;
  project?: ProjectView;
  projectStatus?: { done?: number; total?: number; failure?: string };
  guide?: ProjectGuide;
  guideStatus?: { done?: number; total?: number; failure?: string };
  /** The score of the project, day after day. */
  history?: ScorePoint[];
  /** Day of the picture of the project, when there is one. */
  pictureDay?: string;
  cleanup?: CleanupView;
  cleanupStatus?: { failure?: string };
  scope: ProjectScope;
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

/** What the page needs to write its own texts. */
function languageParts(): Record<string, unknown> {
  const language = currentLanguage();
  return { language, languageNames: LANGUAGE_NAMES, texts: TRANSLATIONS[language] };
}

/** VS Code drops undefined parts from messages, so they are sent as null to clear what the page shows. */
function messageFor(change: Partial<PanelState>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(change).map(([part, content]) => [part, translateTexts(content) ?? null]));
}

/** What the user can do in the page. */
export type PanelRequest =
  | { type: "ready" | "tab"; tab: PanelTab }
  | { type: "fixFile" | "fixProject" | "undo" | "scanCleanup" | "showClaude" | "readGuide" | "takePicture" | "acceptLanguages" | "copyReview" | "reviewWithClaude" }
  | { type: "language"; language: Language }
  | { type: "clean"; keys: string[] }
  | { type: "connectAgents"; connected: boolean }
  | { type: "leaveOut" | "protect"; folder: string }
  | { type: "accept"; accepted: string | number }
  | { type: "fixIssue"; position: number; version: number }
  | { type: "openIssue"; line: number }
  | { type: "openFile"; path: string; line?: number }
  | { type: "scope"; scope: ProjectScope }
  | { type: "copyForAI" | "giveToClaude"; scope: "file" | "project" };

export class PanelPage implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private state: PanelState = { scope: "all", hasClaude: false };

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
        this.changeLanguage();
      }
      this.onRequest(request);
    });
    view.onDidChangeVisibility(() => {
      if (view.visible) {
        // VS Code drops the messages sent to a hidden page: give it the latest state again.
        this.changeLanguage();
        this.onShown();
      }
    });
    view.onDidDispose(() => (this.view = undefined));
  }

  /** Everything again, in the language that was just chosen. */
  changeLanguage(): void {
    void this.view?.webview.postMessage({ ...languageParts(), ...messageFor(this.state) });
  }

  /** Changes a part of what is shown. A part set to undefined goes back to "not ready yet". */
  update(change: Partial<PanelState>): void {
    this.state = { ...this.state, ...change };
    void this.view?.webview.postMessage(messageFor(change));
  }

  private html(webview: vscode.Webview, media: vscode.Uri): string {
    const nonce = randomBytes(NONCE_BYTES).toString("hex");
    const address = (name: string): vscode.Uri => webview.asWebviewUri(vscode.Uri.joinPath(media, name));
    return `<!DOCTYPE html><html lang="${currentLanguage()}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${address("panel.css")}"></head>
<body><main id="page"></main>${SCRIPTS.map((name) => `<script nonce="${nonce}" src="${address(name)}"></script>`).join("")}</body></html>`;
  }
}
