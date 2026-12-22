import * as path from "node:path";
import { Worker } from "node:worker_threads";
import type { AnalyzeOptions, CleanupItem, ProjectReport } from "@humanreadable/core";

/** What the worker needs to start: where the WebAssembly files and the saved cache are. */
export interface WorkerSetup {
  wasmFolder?: string;
  cacheFile: string;
}

export type WorkerRequest =
  | { id: number; task: "project"; fileNames: string[]; options: AnalyzeOptions }
  | { id: number; task: "cleanup"; root: string; fileNames: string[] };

export interface WorkerReply {
  id: number;
  report?: ProjectReport;
  plan?: CleanupItem[];
  error?: string;
}

interface PendingRequest {
  resolve(reply: WorkerReply): void;
  reject(error: Error): void;
}

/**
 * Sends project analyses to a worker thread and gives back their results. The worker is started
 * on the first request and started again if it ever stops.
 */
export class ProjectAnalyzer {
  private worker?: Worker;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();

  constructor(private readonly setup: WorkerSetup) {}

  async analyze(fileNames: string[], options: AnalyzeOptions): Promise<ProjectReport> {
    const reply = await this.send({ id: this.nextId++, task: "project", fileNames, options });
    if (!reply.report) {
      throw new Error("the worker sent no report");
    }
    return reply.report;
  }

  async planCleanup(root: string, fileNames: string[]): Promise<CleanupItem[]> {
    const reply = await this.send({ id: this.nextId++, task: "cleanup", root, fileNames });
    return reply.plan ?? [];
  }

  private send(request: WorkerRequest): Promise<WorkerReply> {
    const worker = this.worker ?? this.startWorker();
    return new Promise((resolve, reject) => {
      this.pending.set(request.id, { resolve, reject });
      worker.postMessage(request);
    });
  }

  private startWorker(): Worker {
    const worker = new Worker(path.join(__dirname, "projectWorker.js"), { workerData: this.setup });
    worker.on("message", (reply: WorkerReply) => this.receive(reply));
    worker.on("error", (error) => this.stopAll(error));
    worker.on("exit", () => this.stopAll(new Error("the analysis worker stopped")));
    this.worker = worker;
    return worker;
  }

  private receive(reply: WorkerReply): void {
    const request = this.pending.get(reply.id);
    this.pending.delete(reply.id);
    if (reply.error) {
      request?.reject(new Error(reply.error));
    } else {
      request?.resolve(reply);
    }
  }

  private stopAll(error: Error): void {
    this.worker = undefined;
    this.pending.forEach((request) => request.reject(error));
    this.pending.clear();
  }

  dispose(): void {
    void this.worker?.terminate();
  }
}
