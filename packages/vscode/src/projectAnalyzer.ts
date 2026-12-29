import * as inspector from "node:inspector";
import * as path from "node:path";
import { Worker } from "node:worker_threads";
import { areAgentsConnected, type AnalyzeOptions, type AppliedProjectFixes, type CleanupItem, type ProjectGuide, type ProjectReport } from "@humanreadable/core";
import { ProjectTasks, type ReportProgress } from "./projectTasks";

// Node gives a worker less memory than the main program: large projects need more. It is a limit, not a reservation.
const WORKER_MEMORY_MB = 4096;

/** What the worker needs to start: where the WebAssembly files and the saved cache are. */
export interface WorkerSetup {
  wasmFolder?: string;
  cacheFile: string;
}

export type WorkerRequest =
  | { id: number; task: "project"; root: string; fileNames: string[]; options: AnalyzeOptions; saveDiagnosis: boolean }
  | { id: number; task: "cleanup" | "guide"; root: string; fileNames: string[] }
  | { id: number; task: "fix"; root: string; fileNames: string[]; options: AnalyzeOptions; testCommand?: string }
  | { id: number; task: "review"; root: string; fileNames: string[]; options: AnalyzeOptions; testCommand?: string };

export interface WorkerReply {
  id: number;
  report?: ProjectReport;
  plan?: CleanupItem[];
  guide?: ProjectGuide;
  fixes?: AppliedProjectFixes;
  /** The review of the last changes, as Markdown. */
  review?: string;
  /** Sent several times before the result, during a long analysis. */
  progress?: { done: number; total: number };
  error?: string;
}

interface PendingRequest {
  resolve(reply: WorkerReply): void;
  reject(error: Error): void;
  reportProgress?: ReportProgress;
}

/**
 * Sends project analyses to a worker thread and gives back their results. The worker is started
 * on the first request and started again if it ever stops.
 */
export class ProjectAnalyzer {
  private worker?: Worker;
  private debugTasks?: ProjectTasks;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();

  constructor(private readonly setup: WorkerSetup) {}

  /** When the AI agents of the project are connected, each analysis also updates the diagnosis they read. */
  async analyze(root: string, fileNames: string[], options: AnalyzeOptions, reportProgress?: ReportProgress): Promise<ProjectReport> {
    const saveDiagnosis = await areAgentsConnected(root);
    const reply = await this.send({ id: this.nextId++, task: "project", root, fileNames, options, saveDiagnosis }, reportProgress);
    if (!reply.report) {
      throw new Error("the worker sent no report");
    }
    return reply.report;
  }

  async planCleanup(root: string, fileNames: string[]): Promise<CleanupItem[]> {
    const reply = await this.send({ id: this.nextId++, task: "cleanup", root, fileNames });
    return reply.plan ?? [];
  }

  /** How to read the project: where it starts, and what the rest relies on. */
  async guide(root: string, fileNames: string[], reportProgress?: ReportProgress): Promise<ProjectGuide> {
    const { guide } = await this.send({ id: this.nextId++, task: "guide", root, fileNames }, reportProgress);
    if (!guide) {
      throw new Error("the worker sent no guide");
    }
    return guide;
  }

  /** Applies every safe fix of the project in one git commit. With a test command, a failing test undoes them. */
  async fixProject(root: string, fileNames: string[], options: AnalyzeOptions, testCommand?: string): Promise<AppliedProjectFixes> {
    const reply = await this.send({ id: this.nextId++, task: "fix", root, fileNames, options, testCommand });
    return reply.fixes ?? { refused: "the worker sent no result", fixedFiles: [] };
  }

  /** What the last changes may have broken, for a person or an AI. */
  async review(root: string, fileNames: string[], options: AnalyzeOptions, testCommand?: string): Promise<string> {
    const { review } = await this.send({ id: this.nextId++, task: "review", root, fileNames, options, testCommand });
    if (review === undefined) {
      throw new Error("the worker sent no review");
    }
    return review;
  }

  private send(request: WorkerRequest, reportProgress?: ReportProgress): Promise<WorkerReply> {
    // VS Code's debugger (F5) keeps new worker threads paused: while debugging, work in place.
    if (inspector.url() !== undefined) {
      this.debugTasks ??= new ProjectTasks(this.setup.cacheFile);
      return this.debugTasks.answer(request, reportProgress);
    }
    const worker = this.worker ?? this.startWorker();
    return new Promise((resolve, reject) => {
      this.pending.set(request.id, { resolve, reject, reportProgress });
      worker.postMessage(request);
    });
  }

  private startWorker(): Worker {
    const worker = new Worker(path.join(__dirname, "projectWorker.js"), {
      workerData: this.setup,
      resourceLimits: { maxOldGenerationSizeMb: WORKER_MEMORY_MB },
    });
    worker.on("message", (reply: WorkerReply) => this.receive(reply));
    worker.on("error", (error) => this.stopAll(error));
    worker.on("exit", () => {
      // A new worker may already have replaced this one: its requests must go on.
      if (this.worker === worker) {
        this.stopAll(new Error("the analysis worker stopped"));
      }
    });
    this.worker = worker;
    return worker;
  }

  private receive(reply: WorkerReply): void {
    const request = this.pending.get(reply.id);
    if (reply.progress) {
      request?.reportProgress?.(reply.progress.done, reply.progress.total);
      return;
    }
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
