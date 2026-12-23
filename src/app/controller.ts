import { samples } from "../samples/index.ts";
import type { WorkerUpdate } from "./protocol.ts";
import type { AppState, ErrorCode, ErrorField, FormInput, RunInput } from "./types.ts";

export type { AppState, ErrorCode, ErrorField, FindingDetails, FindingGroup, FormInput, Progress, TrialGroup,
  TriedInput } from "./types.ts";

const browserSamples = [...samples, {
  id: "top-scores",
  before: `export function top(scores: [number, number, number]): number[] {
  return [...scores].sort((a, b) => b - a).slice(0, 2);
}`,
  after: `export function top(scores: [number, number, number]): number[] {
  return scores.sort((a, b) => b - a).slice(0, 2);
}`,
}];
export const examples = browserSamples.map(({ id }) => ({ id, label: id.replaceAll("-", " ") }));
const initialInput: FormInput = { before: "", after: "", functionName: "", seed: "0", cases: "200" };
export const maxCases = 1_000;
export const maxSeed = 0xffffffff;

type Listener = (state: AppState) => void;
export type StartRun = (
  input: RunInput, receive: (update: WorkerUpdate) => void, fail: () => void,
) => () => void;

export interface AppController {
  getState(): AppState;
  subscribe(listener: Listener): () => void;
  actions: {
    edit<K extends ErrorField>(field: K, value: FormInput[K]): void;
    loadExample(id: string): void;
    run(): void;
    cancel(): void;
    selectFinding(index: number): void;
  };
}

const initialMessage = "Enter two versions of a function or load an example.";
const workerMessage = "The browser worker could not run. Reload this page in a browser that supports Web Workers, then try again.";
const stalledMessage = "The comparison stopped responding and was stopped. Check for an endless loop or try fewer cases, then run again.";
const stallMs = 30_000;

interface ActiveRun {
  stop: (() => void) | undefined;
  deadline: ReturnType<typeof setTimeout> | undefined;
}

function validInteger(value: string, min: number, max: number) {
  const number = Number(value);
  return /^\d+$/.test(value.trim()) && Number.isSafeInteger(number) && number >= min && number <= max;
}

function inputProblem(input: FormInput): { field: ErrorField; message: string } | undefined {
  if (!input.before.trim()) return { field: "before", message: "Enter the BEFORE function, then run again." };
  if (!input.after.trim()) return { field: "after", message: "Enter the AFTER function, then run again." };
  if (!validInteger(input.seed, 0, maxSeed)) {
    return { field: "seed", message: `Enter a whole-number seed from 0 to ${maxSeed}, then run again.` };
  }
  if (!validInteger(input.cases, 1, maxCases)) {
    return { field: "cases", message: `Enter a whole number of cases from 1 to ${maxCases}, then run again.` };
  }
}

export function createController(startRun: StartRun): AppController {
  const listeners = new Set<Listener>();
  let state: AppState = { status: "empty", input: initialInput, trials: [], inconclusive: 0, message: initialMessage };
  let active: ActiveRun | undefined;

  function publish(next: AppState) {
    state = next;
    for (const listener of listeners) {
      if (state !== next) break;
      listener(next);
    }
  }

  function stopActive() {
    const previous = active;
    active = undefined;
    clearTimeout(previous?.deadline);
    previous?.stop?.();
  }

  function run(input: FormInput) {
    stopActive();
    const problem = inputProblem(input);
    if (problem) {
      publish({ status: "unsupported-input", input, trials: [], inconclusive: 0, ...problem });
      return;
    }

    const request: ActiveRun = { stop: undefined, deadline: undefined };
    active = request;
    function fail(code: ErrorCode, message: string) {
      if (active !== request) return;
      stopActive();
      publish({ status: "error", input, trials: state.trials, inconclusive: state.inconclusive, code, message });
    }
    function resetDeadline() {
      clearTimeout(request.deadline);
      request.deadline = setTimeout(() => fail("timeout", stalledMessage), stallMs);
    }
    function receive(update: WorkerUpdate) {
      if (active !== request || state.status !== "working") return;
      if (update.kind === "progress") {
        resetDeadline();
        const inconclusive = state.inconclusive + update.trials.filter((trial) => trial.result === "inconclusive").length;
        publish({ ...state, progress: update.progress, trials: [...state.trials, ...update.trials], inconclusive });
        return;
      }
      stopActive();
      if (update.kind === "error") {
        publish({ status: "error", input, trials: state.trials, inconclusive: state.inconclusive, code: update.code, message: update.message });
        return;
      }
      if (update.kind === "unsupported-input") {
        publish({ status: "unsupported-input", input, trials: state.trials, inconclusive: state.inconclusive, field: update.field, message: update.message });
        return;
      }

      const trials = state.trials.map((trial, index) => ({ ...trial, group: update.trialGroups[index] ?? trial.group,
        findingIndex: update.trialFindings[index] ?? null }));
      const different = trials.filter((trial) => trial.result === "different").length;
      const { inconclusive } = state;
      const countSentence = `${trials.length} ${trials.length === 1 ? "input" : "inputs"} tried, ${different} ${different === 1 ? "differs" : "differ"}. ${inconclusive} inconclusive. No difference found is not a proof.`;
      const finished = { input, trials, groups: update.groups, different, inconclusive, countSentence, functionName: update.functionName,
        generatedCases: update.generatedCases, guessedParameters: update.guessedParameters,
        timeoutBudgetExhausted: update.timeoutBudgetExhausted };
      publish(update.findings.length
        ? { ...finished, status: "result", findings: update.findings, selectedFinding: 0 }
        : { ...finished, status: trials.length > 0 && inconclusive === trials.length ? "inconclusive" : "no-finding" });
    }
    publish({ status: "working", input, trials: [], inconclusive: 0,
      progress: { phase: "preparing", generatedChecked: 0, generatedTotal: null } });
    if (active !== request) return;

    resetDeadline();
    try {
      const stop = startRun({ ...input, seed: Number(input.seed), cases: Number(input.cases) }, receive,
        () => fail("worker", workerMessage));
      if (active === request) request.stop = stop;
      else stop();
    } catch {
      fail("worker", workerMessage);
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => { listeners.delete(listener); };
    },
    actions: {
      edit(field, value) {
        if (state.input[field] === value) return;
        stopActive();
        publish({ status: "empty", input: { ...state.input, [field]: value }, trials: [], inconclusive: 0, message: "Ready to compare." });
      },
      loadExample(id) {
        const example = browserSamples.find((sample) => sample.id === id);
        if (example) run({ ...initialInput, before: example.before, after: example.after });
      },
      run: () => run(state.input),
      cancel() {
        if (state.status !== "working") return;
        stopActive();
        publish({ status: "empty", input: state.input, trials: [], inconclusive: 0, message: "Comparison cancelled. Run again when ready." });
      },
      selectFinding(index) {
        if (state.status !== "result" || !state.findings[index] || state.selectedFinding === index) return;
        publish({ ...state, selectedFinding: index });
      },
    },
  };
}
