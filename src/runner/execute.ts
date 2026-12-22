import { observe } from "../core/observe.ts";
import type { RunResult } from "../core/types.ts";
import type { Request } from "./protocol.ts";

export async function execute(request: Request): Promise<RunResult> {
  try {
    const { program, args } = request;
    const module = { exports: Object.create(null) as Record<string, unknown> };
    const load = new Function("exports", "module", program.code + "\nreturn module.exports;");
    const exports = load(module.exports, module) as Record<string, unknown>;
    const callable = exports[program.entry];
    if (typeof callable !== "function") return { status: "error", message: "Selected export is not callable" };
    return { status: "completed", observation: await observe(callable as (...args: never[]) => unknown, args) };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : String(error) };
  }
}
