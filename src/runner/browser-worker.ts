import { execute } from "./execute.ts";
import type { Message, Request } from "./protocol.ts";

const host = globalThis as unknown as DedicatedWorkerGlobalScope;
const send = host.postMessage.bind(host) as (message: Message) => void;
for (const key of ["fetch", "XMLHttpRequest", "WebSocket", "importScripts", "indexedDB"]) {
  Object.defineProperty(host, key, { value: undefined, configurable: false, writable: false });
}
host.addEventListener("message", async (event: MessageEvent<Request>) => {
  const request = event.data;
  if (request.kind === "run") send({ kind: "result", id: request.id, result: await execute(request) });
});
send({ kind: "ready" });
