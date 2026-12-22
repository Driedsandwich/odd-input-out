import type { Input, Program, RunResult } from "../core/types.ts";

export interface Request {
  kind: "run";
  id: number;
  program: Program;
  args: Input[];
}

export type Message = { kind: "ready" } | { kind: "result"; id: number; result: RunResult };

export interface Endpoint {
  send(request: Request): void;
  onMessage(listener: (message: Message) => void): () => void;
  onFailure(listener: (message: string) => void): () => void;
  stop(): Promise<void>;
}
