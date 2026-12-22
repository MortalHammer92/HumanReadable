import type { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import {
  analyzeSource,
  configToAnalyzeOptions,
  findConfig,
  fixSource,
  isProvenFix,
  isIgnored,
  languageFromFileName,
  mergeAnalyzeOptions,
  type AnalyzeOptions,
  type Issue,
  type Point,
} from "@humanreadable/core";
import { MethodNotFound, RpcConnection } from "./rpc";

// Values defined by the Language Server Protocol.
const FULL_TEXT_SYNC = 1;
const SEVERITY_WARNING = 2;
const SEVERITY_INFORMATION = 3;
const FIX_ALL_KIND = "source.fixAll.humanreadable";

interface LspRange {
  start: { line: number; character: number };
  end: { line: number; character: number };
}

interface OpenDocument {
  text: string;
  issues: Issue[];
}

function toPosition(point: Point): { line: number; character: number } {
  return { line: point.row, character: point.column };
}

function toRange(start: Point, end: Point): LspRange {
  return { start: toPosition(start), end: toPosition(end) };
}

function intersects(issue: Issue, range: LspRange): boolean {
  const startsAfter = issue.start.row > range.end.line || (issue.start.row === range.end.line && issue.start.column > range.end.character);
  const endsBefore = issue.end.row < range.start.line || (issue.end.row === range.start.line && issue.end.column < range.start.character);
  return !startsAfter && !endsBefore;
}

/** Analysis options for a file: its project's .humanreadable.json, or undefined when the file is ignored. */
async function optionsFor(fileName: string): Promise<AnalyzeOptions | undefined> {
  const loaded = await findConfig(fileName);
  if (loaded && isIgnored(fileName, loaded.directory, loaded.config.ignore ?? [])) {
    return undefined;
  }
  return mergeAnalyzeOptions(loaded ? configToAnalyzeOptions(loaded.config) : {}, { fileName });
}

/**
 * A Language Server Protocol server: any editor that speaks LSP (Neovim, Helix, Zed, Sublime…)
 * gets HumanReadable's underlines, quick fixes and "fix all" from `humanreadable lsp`.
 */
class HumanReadableLanguageServer {
  readonly connection: RpcConnection;
  private readonly documents = new Map<string, OpenDocument>();
  private readonly handlers: Record<string, (params: any) => unknown> = {
    initialize: () => ({
      capabilities: { textDocumentSync: FULL_TEXT_SYNC, codeActionProvider: { codeActionKinds: ["quickfix", FIX_ALL_KIND] } },
      serverInfo: { name: "HumanReadable", version: this.version },
    }),
    initialized: () => undefined,
    "textDocument/didOpen": ({ textDocument }) => this.update(textDocument.uri, textDocument.text),
    "textDocument/didChange": ({ textDocument, contentChanges }) =>
      this.update(textDocument.uri, contentChanges[contentChanges.length - 1]?.text ?? ""),
    "textDocument/didSave": () => undefined,
    "textDocument/didClose": ({ textDocument }) => this.close(textDocument.uri),
    "textDocument/codeAction": ({ textDocument, range }) => this.codeActions(textDocument.uri, range),
    shutdown: () => null,
    exit: () => this.onExit(),
  };

  constructor(
    incoming: Readable,
    outgoing: Writable,
    private readonly version: string,
    private readonly onExit: () => void,
  ) {
    this.connection = new RpcConnection(incoming, outgoing, "content-length", (method, params) => {
      const handle = this.handlers[method];
      if (!handle) {
        throw new MethodNotFound(`Unknown method: ${method}`);
      }
      return handle(params);
    });
  }

  private async update(uri: string, text: string): Promise<void> {
    this.documents.set(uri, { text, issues: [] });
    await this.publish(uri);
  }

  private close(uri: string): void {
    this.documents.delete(uri);
    this.connection.notify("textDocument/publishDiagnostics", { uri, diagnostics: [] });
  }

  private async publish(uri: string): Promise<void> {
    const document = this.documents.get(uri);
    const fileName = fileURLToPath(uri);
    const language = languageFromFileName(fileName);
    const options = await optionsFor(fileName);
    if (!document || !language || !options) {
      this.connection.notify("textDocument/publishDiagnostics", { uri, diagnostics: [] });
      return;
    }
    document.issues = await analyzeSource(document.text, language, options);
    const diagnostics = document.issues.map((issue) => ({
      range: toRange(issue.start, issue.end),
      severity: issue.severity === "warning" ? SEVERITY_WARNING : SEVERITY_INFORMATION,
      code: issue.ruleId,
      source: "HumanReadable",
      message: issue.message,
    }));
    this.connection.notify("textDocument/publishDiagnostics", { uri, diagnostics });
  }

  private async codeActions(uri: string, range: LspRange): Promise<object[]> {
    const document = this.documents.get(uri);
    if (!document) {
      return [];
    }
    const language = languageFromFileName(fileURLToPath(uri));
    const offered: Issue[] = [];
    for (const issue of document.issues.filter((found) => found.fix && intersects(found, range))) {
      // A safe fix is offered only once proven; the others need a person's choice anyway.
      if (issue.fix?.safety !== "safe" || (language && (await isProvenFix(document.text, issue, language)))) {
        offered.push(issue);
      }
    }
    const quickFixes: object[] = offered
      .map((issue) => ({
        title: `HumanReadable: ${issue.fix?.title}`,
        kind: "quickfix",
        isPreferred: issue.fix?.safety === "safe",
        edit: { changes: { [uri]: (issue.fix?.edits ?? []).map((edit) => ({ range: toRange(edit.start, edit.end), newText: edit.newText })) } },
      }));
    const fixAll = await this.fixAllAction(uri, document);
    return fixAll ? [...quickFixes, fixAll] : quickFixes;
  }

  /** One action that applies every safe fix of the document, used by "fix all" and on save. */
  private async fixAllAction(uri: string, document: OpenDocument): Promise<object | undefined> {
    const fileName = fileURLToPath(uri);
    const language = languageFromFileName(fileName);
    const options = await optionsFor(fileName);
    if (!language || !options || !document.issues.some((issue) => issue.fix?.safety === "safe")) {
      return undefined;
    }
    const fixed = await fixSource(document.text, language, options);
    const lines = document.text.split("\n");
    const end = { row: lines.length - 1, column: (lines[lines.length - 1] ?? "").length };
    const wholeFile = toRange({ row: 0, column: 0 }, end);
    return { title: "HumanReadable: fix all safe issues", kind: FIX_ALL_KIND, edit: { changes: { [uri]: [{ range: wholeFile, newText: fixed.source }] } } };
  }
}

export function startLanguageServer(incoming: Readable, outgoing: Writable, version: string, onExit: () => void): RpcConnection {
  return new HumanReadableLanguageServer(incoming, outgoing, version, onExit).connection;
}
