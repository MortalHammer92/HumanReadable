import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PassThrough } from "node:stream";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { startLanguageServer } from "../src/lsp";
import { startMcpServer } from "../src/mcp";

/** Collects what a server writes, and waits until a message matching `isWanted` arrives. */
function listen(fromServer: PassThrough): (isWanted: (message: any) => boolean) => Promise<any> {
  let received = "";
  const waiting: [(message: any) => boolean, (message: any) => void][] = [];
  fromServer.on("data", (chunk: Buffer) => {
    received += chunk.toString("utf8");
    const messages = received.split(/Content-Length: \d+\r\n\r\n|\n/).filter((part) => part.trim().startsWith("{"));
    for (const [isWanted, resolve] of [...waiting]) {
      const found = messages.map((text) => JSON.parse(text)).find(isWanted);
      if (found) {
        waiting.splice(waiting.findIndex(([wanted]) => wanted === isWanted), 1);
        resolve(found);
      }
    }
  });
  return (isWanted) => new Promise((resolve) => waiting.push([isWanted, resolve]));
}

function lspFrame(message: object): string {
  const json = JSON.stringify(message);
  return `Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}`;
}

describe("language server", () => {
  it("publishes diagnostics and offers fixes", async () => {
    const toServer = new PassThrough();
    const fromServer = new PassThrough();
    const waitFor = listen(fromServer);
    startLanguageServer(toServer, fromServer, "test", () => undefined);
    const uri = pathToFileURL(path.join(os.tmpdir(), "hr-lsp-check.py")).href;
    toServer.write(lspFrame({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }));
    const initialized = await waitFor((message) => message.id === 1);
    expect(initialized.result.capabilities.textDocumentSync).toBe(1);

    const text = "def count(users):\n    # set total to zero\n    total = 0\n    return total\n";
    toServer.write(lspFrame({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: { uri, languageId: "python", version: 1, text } } }));
    const published = await waitFor((message) => message.method === "textDocument/publishDiagnostics");
    expect(published.params.diagnostics.map((diagnostic: any) => diagnostic.code)).toEqual(["HR005"]);

    const range = { start: { line: 1, character: 4 }, end: { line: 1, character: 4 } };
    toServer.write(lspFrame({ jsonrpc: "2.0", id: 2, method: "textDocument/codeAction", params: { textDocument: { uri }, range, context: { diagnostics: [] } } }));
    const actions = await waitFor((message) => message.id === 2);
    expect(actions.result.map((action: any) => action.kind)).toEqual(["quickfix", "source.fixAll.humanreadable"]);
  });
});

describe("MCP server", () => {
  it("lists its tools and scans a folder for an AI agent", async () => {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), "hr-mcp-"));
    await fs.writeFile(path.join(project, "orders.py"), "def process_data(data):\n    return data\n");
    const toServer = new PassThrough();
    const fromServer = new PassThrough();
    const waitFor = listen(fromServer);
    startMcpServer(toServer, fromServer, "test");
    toServer.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })}\n`);
    expect((await waitFor((message) => message.id === 1)).result.serverInfo.name).toBe("humanreadable");

    toServer.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })}\n`);
    const tools = (await waitFor((message) => message.id === 2)).result.tools.map((tool: any) => tool.name);
    expect(tools).toEqual(["humanreadable_scan", "humanreadable_fix", "humanreadable_clean", "humanreadable_report", "humanreadable_next", "humanreadable_review", "humanreadable_guide"]);

    toServer.write(`${JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "humanreadable_scan", arguments: { path: project } } })}\n`);
    const scan = JSON.parse((await waitFor((message) => message.id === 3)).result.content[0].text);
    expect(scan.tasks.map((task: any) => task.rule)).toEqual(["HR003 vague-name", "HR003 vague-name"]);
    expect(scan.tasks[0].instruction).toContain("Rename");
  });
});
