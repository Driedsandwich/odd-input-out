import { parentPort } from "node:worker_threads";
import { execute } from "./execute.ts";
import type { Message, Request } from "./protocol.ts";

if (!parentPort) throw new Error("A worker message port is required");
const port = parentPort;
function send(message: Message) {
  port.postMessage(message);
}
port.on("message", async (request: Request) => {
  if (request.kind === "run") send({ kind: "result", id: request.id, result: await execute(request) });
});
send({ kind: "ready" });
