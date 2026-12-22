import type { Endpoint, Message } from "./protocol.ts";

export function browserEndpoint(worker: Worker): Endpoint {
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
}
