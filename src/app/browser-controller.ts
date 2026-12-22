import ComparisonWorker from "./run-worker.ts?worker&inline";
import { createController } from "./controller.ts";
import type { WorkerUpdate } from "./protocol.ts";

export { examples, maxCases, maxSeed } from "./controller.ts";
export type { AppState } from "./controller.ts";

export function createBrowserController() {
  return createController((input, receive, fail) => {
    const worker = new ComparisonWorker();
    worker.addEventListener("message", (event: MessageEvent<WorkerUpdate>) => receive(event.data));
    worker.addEventListener("error", fail);
    worker.addEventListener("messageerror", fail);
    try {
      worker.postMessage(input);
    } catch (error) {
      worker.terminate();
      throw error;
    }
    return () => worker.terminate();
  });
}
