import type { Runner } from "../core/types.ts";
import { workerRunner } from "./worker-runner.ts";
import type { WorkerRunnerOptions } from "./worker-runner.ts";
import type { Message } from "./protocol.ts";

export type { WorkerRunnerOptions } from "./worker-runner.ts";

/** Create a browser module-worker runner. Vite follows the static worker URL. */
export function createBrowserRunner(options: WorkerRunnerOptions = {}): Runner {
  return workerRunner(() => {
    const worker = new Worker(new URL("./browser-worker.js", import.meta.url), { type: "module" });
    return {
      send: (request) => worker.postMessage(request),
      onMessage(listener) {
        const receive = (event: MessageEvent<Message>) => listener(event.data);
        worker.addEventListener("message", receive);
        return () => worker.removeEventListener("message", receive);
      },
      onFailure(listener) {
        const fail = (event: ErrorEvent) => listener(event.message || "Browser worker failed");
        const malformed = () => listener("Browser worker message could not be deserialized");
        worker.addEventListener("error", fail);
        worker.addEventListener("messageerror", malformed);
        return () => {
          worker.removeEventListener("error", fail);
          worker.removeEventListener("messageerror", malformed);
        };
      },
      async stop() { worker.terminate(); },
    };
  }, options);
}
