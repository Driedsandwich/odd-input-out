import { afterEach, describe, expect, it, vi } from "vitest";
import { createController, examples } from "../src/app/controller.ts";
import type { StartRun } from "../src/app/controller.ts";
import type { WorkerUpdate } from "../src/app/protocol.ts";
import type { FindingDetails, RunInput, TriedInput } from "../src/app/types.ts";
import { snapshot } from "../src/core/snapshot.ts";

function setup() {
  const requests: Array<{ input: RunInput; receive: (update: WorkerUpdate) => void; fail: () => void;
    stop: ReturnType<typeof vi.fn> }> = [];
  const start: StartRun = (input, receive, fail) => {
    const stop = vi.fn();
    requests.push({ input, receive, fail, stop });
    return stop;
  };
  const controller = createController(start);
  const load = () => {
    controller.actions.loadExample(examples[0]!.id);
    return requests.at(-1)!;
  };
  return { ...controller, load, requests };
}

const before = { status: "completed", observation: { thenable: false,
  outcome: { kind: "return", value: 1 }, argumentsAfter: snapshot([[2, 1]]) } } as const;
const after = { ...before, observation: { ...before.observation, argumentsAfter: snapshot([[1, 2]]) } };
const same: TriedInput = { input: snapshot([NaN, -0, undefined]), result: "same", category: "same",
  before, after: before, findingIndex: null, group: { kind: "category", category: "same" } };
const different: TriedInput = { input: snapshot([[2, 1]]), result: "different", category: "different-mutation",
  before, after, findingIndex: null, group: { kind: "category", category: "different-mutation" } };
const finding: FindingDetails = {
  category: "different-mutation",
  reducedInput: different.input,
  reducedInputCount: 2,
  reducedInputs: [different.input, snapshot([[3, 2]])],
  before,
  after,
  locallyMinimal: true,
  vitest: { kind: "available", text: "test text", message: "Set up the subject export." },
};
const progress = (trials: TriedInput[], generatedChecked = trials.length): WorkerUpdate => ({
  kind: "progress", progress: { phase: "checking", generatedChecked, generatedTotal: 2 }, trials,
});
const complete: WorkerUpdate = {
  kind: "complete", functionName: "firstPriority", generatedCases: 2, guessedParameters: [], timeoutBudgetExhausted: false, trialGroups: [same.group, { kind: "finding", index: 0 }],
  trialFindings: [null, 0],
  groups: [{ category: "different-mutation", predicate: null, matchingTrials: 0 }],
  findings: [finding, { ...finding, vitest: { kind: "unavailable", message: "Try a stable comparison." } }],
};

afterEach(() => vi.useRealTimers());

describe("browser controller", () => {
  it("starts empty, subscribes immediately, and unsubscribes", () => {
    const controller = setup();
    const notify = vi.fn();
    const unsubscribe = controller.subscribe(notify);
    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status: "empty", trials: [] }));
    unsubscribe();
    controller.load();
    expect(notify).toHaveBeenCalledTimes(1);
    controller.actions.cancel();
  });

  it("streams ordered attempts, finalizes groups, and exposes a selected finding in serialisable state", () => {
    const controller = setup();
    const request = controller.load();
    expect(controller.getState()).toMatchObject({ status: "working", progress: { phase: "preparing", generatedTotal: null } });
    request.receive(progress([same]));
    const first = controller.getState();
    expect(first).toMatchObject({ status: "working", trials: [same], progress: { generatedChecked: 1 } });
    request.receive(progress([different], 2));
    expect(first.trials).toEqual([same]);
    expect(controller.getState().trials).toEqual([same, different]);
    request.receive(complete);
    expect(request.stop).toHaveBeenCalledTimes(1);
    expect(controller.getState()).toMatchObject({
      status: "result", different: 1, functionName: "firstPriority", selectedFinding: 0, findings: [finding, expect.anything()],
      countSentence: "2 inputs tried, 1 differs. 0 inconclusive. No difference found is not a proof.",
      trials: [same, { ...different, findingIndex: 0, group: { kind: "finding", index: 0 } }],
    });
    expect(JSON.parse(JSON.stringify(controller.getState()))).toEqual(controller.getState());
    controller.actions.selectFinding(1);
    controller.actions.selectFinding(99);
    expect(controller.getState()).toMatchObject({ selectedFinding: 1 });
  });

  it("publishes no finding and repeats with the exact same request", () => {
    const controller = setup();
    const first = controller.load();
    first.receive(progress([same]));
    first.receive({ kind: "complete", functionName: "shippingTotal", generatedCases: 1, guessedParameters: [], timeoutBudgetExhausted: false, trialGroups: [same.group], trialFindings: [null], groups: [], findings: [] });
    expect(controller.getState()).toMatchObject({
      status: "no-finding", different: 0, countSentence: "1 input tried, 0 differ. 0 inconclusive. No difference found is not a proof.",
    });
    controller.actions.run();
    expect(controller.requests[1]?.input).toEqual(first.input);
    controller.actions.cancel();
  });

  it("cancels explicitly and ignores a cancelled run's progress, completion, and failure", () => {
    const controller = setup();
    const request = controller.load();
    request.receive(progress([same]));
    controller.actions.cancel();
    const cancelled = controller.getState();
    expect(cancelled).toMatchObject({ status: "empty", trials: [], message: expect.stringContaining("cancelled") });
    request.receive(progress([different]));
    request.receive(complete);
    request.fail();
    expect(controller.getState()).toBe(cancelled);
    expect(request.stop).toHaveBeenCalledTimes(1);
  });

  it("cancels the previous run before starting a newer request and ignores a late result", () => {
    const controller = setup();
    const old = controller.load();
    controller.actions.run();
    const replacement = controller.requests[1]!;
    expect(old.stop).toHaveBeenCalledTimes(1);
    old.receive(complete);
    expect(controller.getState()).toMatchObject({ status: "working", trials: [] });
    replacement.receive(progress([same, different]));
    replacement.receive(complete);
    old.receive({ kind: "error", code: "execution", message: "Old error." });
    expect(controller.getState()).toMatchObject({ status: "result", different: 1 });
  });

  it("cancels when editing and clears stale results", () => {
    const controller = setup();
    const request = controller.load();
    controller.actions.edit("seed", "42");
    request.receive(complete);
    expect(request.stop).toHaveBeenCalledTimes(1);
    expect(controller.getState()).toMatchObject({ status: "empty", input: { seed: "42" }, trials: [] });
  });

  it.each([
    ["before", "", /enter the BEFORE function/i],
    ["after", "", /enter the AFTER function/i],
    ["seed", "4294967296", /whole-number seed/i],
    ["cases", "0", /whole number of cases/i],
  ] as const)("reports invalid %s before starting a worker", (field, value, message) => {
    const controller = setup();
    controller.load();
    controller.actions.edit(field, value);
    controller.actions.run();
    expect(controller.requests).toHaveLength(1);
    expect(controller.getState()).toMatchObject({ status: "unsupported-input", field, message: expect.stringMatching(message) });
  });

  it("reports unsupported source from analysis", () => {
    const controller = setup();
    const message = "Remove imports and provide a self-contained function.";
    controller.load().receive({ kind: "unsupported-input", field: "after", message });
    expect(controller.getState()).toMatchObject({ status: "unsupported-input", field: "after", message });
  });

  it.each([
    ["execution", "Return a supported value and try again."],
    ["timeout", "Check for an endless loop and try again."],
  ] as const)("reports a worker %s error and retains streamed trials", (code, message) => {
    const controller = setup();
    const request = controller.load();
    request.receive(progress([same]));
    request.receive({ kind: "error", code, message });
    expect(controller.getState()).toMatchObject({ status: "error", code, message, trials: [same] });
    expect(request.stop).toHaveBeenCalledTimes(1);
  });

  it("reports worker launch and message failures with a recovery step", () => {
    const controller = setup();
    controller.load().fail();
    const launchFailure = createController(() => { throw new Error("failed to launch"); });
    launchFailure.actions.loadExample(examples[0]!.id);
    for (const state of [controller.getState(), launchFailure.getState()]) {
      expect(state).toMatchObject({ status: "error", code: "worker", message: expect.stringMatching(/reload.+try again/i) });
    }
  });

  it("terminates an unresponsive worker and accepts a new run", () => {
    vi.useFakeTimers();
    const controller = setup();
    const request = controller.load();
    vi.advanceTimersByTime(25_000);
    request.receive(progress([same]));
    vi.advanceTimersByTime(25_000);
    expect(controller.getState().status).toBe("working");
    vi.advanceTimersByTime(5_000);
    expect(controller.getState()).toMatchObject({ status: "error", code: "timeout", trials: [same],
      message: expect.stringMatching(/stopped.+run again/i) });
    expect(request.stop).toHaveBeenCalledTimes(1);
    controller.actions.run();
    expect(controller.getState().status).toBe("working");
    controller.actions.cancel();
  });
});
