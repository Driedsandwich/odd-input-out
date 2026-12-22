import type { Runner } from "../core/types.ts";
import { workerRunner } from "./worker-runner.ts";
import type { WorkerRunnerOptions } from "./worker-runner.ts";
import { browserEndpoint } from "./browser-endpoint.ts";

export type { WorkerRunnerOptions } from "./worker-runner.ts";

/** Create a browser module-worker runner. Vite follows the static worker URL. */
export function createBrowserRunner(options: WorkerRunnerOptions = {}): Runner {
  return workerRunner(() => {
    return browserEndpoint(new Worker(new URL("./browser-worker.js", import.meta.url), { type: "module" }));
  }, options);
}
