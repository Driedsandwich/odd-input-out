import { snapshot, snapshotOrdered } from "./snapshot.ts";
import type { Input, Observation } from "./types.ts";

type Callable = (...args: never[]) => unknown;
type SettledObservation = Omit<Observation, "thenable">;
interface ObserveOptions {
  recordThenable: true;
  objectOrders?: Record<string, string[]>;
}

/** Invoke a callable and snapshot its outcome and arguments after settlement. */
export function observe(callable: Callable, args: Input[]): Promise<SettledObservation>;
export function observe(callable: Callable, args: Input[], options: ObserveOptions): Promise<Observation>;
export async function observe(callable: Callable, args: Input[], options?: ObserveOptions): Promise<SettledObservation | Observation> {
  let kind: "return" | "throw" = "return";
  let value: unknown;
  let thenable = false;
  try {
    const returned = Reflect.apply(callable, undefined, args);
    value = options ? returned : await returned;
  } catch (error) {
    value = error;
    kind = "throw";
  }
  if (options && kind === "return" && value !== null && (typeof value === "object" || typeof value === "function")) {
    const receiver = value;
    const then: unknown = Reflect.get(receiver, "then");
    if (typeof then === "function") {
      thenable = true;
      try {
        // Assimilate the captured method through await, keeping its receiver and reading it only once.
        value = await { then: (resolve: (result: unknown) => void, reject: (error: unknown) => void) =>
          Reflect.apply(then, receiver, [resolve, reject]) as void };
      } catch (error) {
        kind = "throw";
        value = error;
      }
    }
  }
  if (options && kind === "return" && !thenable) await undefined;
  const settled = { outcome: { kind, value: snapshotOrdered(value, kind === "return" ? options?.objectOrders : undefined) },
    argumentsAfter: snapshot(args) };
  // Keep the two-argument shape used by previously generated Vitest files.
  return options?.recordThenable ? { ...settled, thenable } : settled;
}
