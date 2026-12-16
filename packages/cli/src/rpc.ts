import type { Readable, Writable } from "node:stream";

/** A JSON-RPC 2.0 message, as used by the Language Server Protocol and the Model Context Protocol. */
export interface RpcMessage {
  jsonrpc: "2.0";
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

export type RpcHandler = (method: string, params: unknown) => Promise<unknown> | unknown;

/** Error codes defined by JSON-RPC. */
export const METHOD_NOT_FOUND = -32601;
export const INTERNAL_ERROR = -32603;

export class MethodNotFound extends Error {}

/**
 * Two ways to cut a stream into messages: LSP puts a `Content-Length` header before each message,
 * MCP over stdio writes one message per line.
 */
export type Framing = "content-length" | "lines";

function encode(message: RpcMessage, framing: Framing): string {
  const json = JSON.stringify(message);
  return framing === "lines" ? `${json}\n` : `Content-Length: ${Buffer.byteLength(json, "utf8")}\r\n\r\n${json}`;
}

/** Reads the next complete message from the buffer, or returns undefined if it is not all there yet. */
function takeMessage(buffer: Buffer, framing: Framing): { message: string; rest: Buffer } | undefined {
  if (framing === "lines") {
    const end = buffer.indexOf("\n");
    return end === -1 ? undefined : { message: buffer.subarray(0, end).toString("utf8"), rest: buffer.subarray(end + 1) };
  }
  const headerEnd = buffer.indexOf("\r\n\r\n");
  const length = /Content-Length: *(\d+)/i.exec(buffer.subarray(0, Math.max(headerEnd, 0)).toString("ascii"))?.[1];
  if (headerEnd === -1 || length === undefined) {
    return undefined;
  }
  const bodyStart = headerEnd + "\r\n\r\n".length;
  const bodyEnd = bodyStart + Number(length);
  if (buffer.length < bodyEnd) {
    return undefined;
  }
  return { message: buffer.subarray(bodyStart, bodyEnd).toString("utf8"), rest: buffer.subarray(bodyEnd) };
}

/** A connection that answers requests with `handler` and can send notifications to the client. */
export class RpcConnection {
  private buffer: Buffer = Buffer.alloc(0);

  constructor(
    incoming: Readable,
    private readonly outgoing: Writable,
    private readonly framing: Framing,
    private readonly handler: RpcHandler,
  ) {
    incoming.on("data", (chunk: Buffer) => this.receive(chunk));
  }

  notify(method: string, params: unknown): void {
    this.outgoing.write(encode({ jsonrpc: "2.0", method, params }, this.framing));
  }

  private receive(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (let taken = takeMessage(this.buffer, this.framing); taken; taken = takeMessage(this.buffer, this.framing)) {
      this.buffer = taken.rest;
      if (taken.message.trim() !== "") {
        void this.handle(JSON.parse(taken.message) as RpcMessage);
      }
    }
  }

  private async handle(message: RpcMessage): Promise<void> {
    if (!message.method) {
      return;
    }
    const isRequest = message.id !== undefined && message.id !== null;
    try {
      const answer = await this.handler(message.method, message.params);
      if (isRequest) {
        this.outgoing.write(encode({ jsonrpc: "2.0", id: message.id, result: answer ?? null }, this.framing));
      }
    } catch (error) {
      if (isRequest) {
        const code = error instanceof MethodNotFound ? METHOD_NOT_FOUND : INTERNAL_ERROR;
        const reply: RpcMessage = { jsonrpc: "2.0", id: message.id, error: { code, message: (error as Error).message } };
        this.outgoing.write(encode(reply, this.framing));
      }
    }
  }
}
