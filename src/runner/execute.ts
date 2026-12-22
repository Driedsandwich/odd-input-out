import { observe } from "../core/observe.ts";
import type { RunResult } from "../core/types.ts";
import type { Request } from "./protocol.ts";

function errorMessage(error: unknown): string {
  try {
    return String(error instanceof Error ? error.message : error);
  } catch {
    return "The error message could not be recorded";
  }
}

export async function execute(request: Request): Promise<RunResult> {
  try {
    const { program, args } = request;
    const module = { exports: Object.create(null) as Record<string, unknown> };
    const load = new Function("exports", "module", program.code + "\nreturn module.exports;");
    const exports = load(module.exports, module) as Record<string, unknown>;
    const callable = exports[program.entry];
    if (typeof callable !== "function") return { status: "error", message: "Selected export is not callable" };
    try {
      const objectOrders: Record<string, string[]> = {};
      const observation = await observe(callable as (...args: never[]) => unknown, args, { recordThenable: true, objectOrders });
      return { status: "completed", observation, objectOrders };
    } catch (error) {
      return { status: "unrecordable", reason: errorMessage(error) };
    }
  } catch (error) {
    return { status: "error", message: errorMessage(error) };
  }
}
