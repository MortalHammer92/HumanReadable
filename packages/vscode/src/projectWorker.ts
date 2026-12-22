// Runs in a worker thread, so that a project of thousands of files never freezes VS Code.
import { parentPort, workerData } from "node:worker_threads";
import { useBundledWasm } from "@humanreadable/core";
import type { WorkerRequest, WorkerSetup } from "./projectAnalyzer";
import { ProjectTasks } from "./projectTasks";

const setup = workerData as WorkerSetup;
if (setup.wasmFolder) {
  useBundledWasm(setup.wasmFolder);
}
const tasks = new ProjectTasks(setup.cacheFile);

parentPort?.on("message", (request: WorkerRequest) => {
  const reportProgress = (done: number, total: number): void => parentPort?.postMessage({ id: request.id, progress: { done, total } });
  tasks.answer(request, reportProgress).then(
    (reply) => parentPort?.postMessage(reply),
    (error: unknown) => parentPort?.postMessage({ id: request.id, error: error instanceof Error ? error.message : String(error) }),
  );
});
