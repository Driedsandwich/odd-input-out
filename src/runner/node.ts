import { Worker } from "node:worker_threads";
import type { Runner } from "../core/types.ts";
import { workerRunner } from "./worker-runner.ts";
import type { WorkerRunnerOptions } from "./worker-runner.ts";

export type { WorkerRunnerOptions } from "./worker-runner.ts";

/** Create a runner with a separate Node worker thread for each side. Close it when finished. */
export function createNodeRunner(options: WorkerRunnerOptions = {}): Runner {
  return workerRunner(() => {
    const source = new URL(import.meta.url).pathname.endsWith(".ts");
    const worker = new Worker(new URL(source ? "./node-worker.ts" : "./node-worker.js", import.meta.url),
      { execArgv: source ? ["--experimental-strip-types", "--disable-warning=ExperimentalWarning"] : [],
        resourceLimits: { maxOldGenerationSizeMb: 128 }, stdout: true });
    worker.stdout.resume();
    return {
      send: (request) => worker.postMessage(request),
      onMessage(listener) {
        worker.on("message", listener);
        return () => { worker.off("message", listener); };
      },
      onFailure(listener) {
        const onError = (error: Error) => listener(error.message);
        const onExit = (code: number) => listener("Worker exited with code " + code);
        worker.on("error", onError);
        worker.on("exit", onExit);
        return () => {
          worker.off("error", onError);
          worker.off("exit", onExit);
        };
      },
      async stop() { await worker.terminate(); },
    };
  }, options);
}
