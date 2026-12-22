import { snapshot } from "./snapshot.ts";
import type { Input, Observation } from "./types.ts";

/** Invoke a callable and snapshot its outcome and arguments after settlement. */
export async function observe(callable: (...args: never[]) => unknown, args: Input[]): Promise<Observation> {
  let kind: "return" | "throw";
  let value: unknown;
  try {
    value = await Reflect.apply(callable, undefined, args);
    kind = "return";
  } catch (error) {
    value = error;
    kind = "throw";
  }
  return { outcome: { kind, value: snapshot(value) }, argumentsAfter: snapshot(args) };
}
