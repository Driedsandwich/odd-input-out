import type { Input, Program, Runner, RunResult } from "../core/types.ts";
import type { Endpoint, Message } from "./protocol.ts";

type Exchange = Message | { kind: "failure"; message: string } | { kind: "deadline" };

function exchange(endpoint: Endpoint, deadline: number, accept: (message: Message) => boolean,
  dispatch?: () => void): Promise<Exchange> {
  return new Promise((resolve) => {
    function finish(value: Exchange) {
      clearTimeout(timer);
      removeMessage();
      removeFailure();
      resolve(value);
    }
    const timer = setTimeout(() => finish({ kind: "deadline" }), deadline);
    const removeMessage = endpoint.onMessage((message) => {
      if (message && accept(message)) finish(message);
    });
    const removeFailure = endpoint.onFailure((message) => finish({ kind: "failure", message }));
    try {
      dispatch?.();
    } catch (error) {
      finish({ kind: "failure", message: error instanceof Error ? error.message : String(error) });
    }
  });
}

export interface WorkerRunnerOptions {
  /** Time allowed for worker startup. The invocation deadline begins once it is ready. */
  startupTimeoutMs?: number;
  /** Default invocation deadline, including module evaluation and snapshotting. */
  timeoutMs?: number;
}

export function validateDeadline(value: number): void {
  if (!Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647) {
    throw new Error("Worker deadlines must be integers from 1 to 2147483647 milliseconds");
  }
}

export function workerRunner(create: () => Endpoint, options: WorkerRunnerOptions): Runner {
  const before = workerLane(create, options);
  const after = workerLane(create, options);
  return {
    run(program, args, timeout, side = "before") {
      return (side === "before" ? before : after).run(program, args, timeout);
    },
    async close() { await Promise.all([before.close(), after.close()]); },
  };
}

function workerLane(create: () => Endpoint, options: WorkerRunnerOptions): Runner {
  const { startupTimeoutMs = 5000, timeoutMs = 100 } = options;
  validateDeadline(startupTimeoutMs);
  validateDeadline(timeoutMs);

  let endpoint: Endpoint | undefined;
  let removeIdleFailure: (() => void) | undefined;
  let health: string | undefined;
  let queue = Promise.resolve();
  let nextId = 0;
  let closed = false;

  async function stop() {
    const remove = removeIdleFailure;
    removeIdleFailure = undefined;
    const current = endpoint;
    endpoint = undefined;
    try {
      await current?.stop();
    } finally {
      remove?.();
      health = undefined;
    }
  }

  async function run(program: Program, args: readonly Input[], timeout: number): Promise<RunResult> {
    try {
      if (health) await stop();
      if (!endpoint) {
        endpoint = create();
        removeIdleFailure = endpoint.onFailure((message) => { health = message; });
        const started = await exchange(endpoint, startupTimeoutMs, (message) => message.kind === "ready");
        if (started.kind !== "ready") {
          await stop();
          return { status: "error", message: started.kind === "failure" ? started.message : "Worker startup deadline exceeded" };
        }
      }
      const current = endpoint;
      const id = ++nextId;
      const result = await exchange(current, timeout, (message) => message.kind === "result" && message.id === id,
        () => current.send({ kind: "run", id, program, args: [...args] }));
      if (result.kind === "result") return result.result;
      await stop();
      return result.kind === "deadline" ? { status: "timeout" }
        : { status: "error", message: result.kind === "failure" ? result.message : "Unexpected worker response" };
    } catch (error) {
      await stop();
      return { status: "error", message: error instanceof Error ? error.message : String(error) };
    }
  }

  return {
    run(program, args, deadline = timeoutMs) {
      validateDeadline(deadline);
      if (closed) return Promise.resolve({ status: "error", message: "Worker runner is closed" });
      // Capture the input while the caller owns it, before this job enters the queue.
      const captured = structuredClone(args);
      const task = queue.then(() => run(program, captured, deadline));
      queue = task.then(() => {}, () => {});
      return task;
    },
    async close() {
      closed = true;
      await queue;
      await stop();
    },
  };
}
