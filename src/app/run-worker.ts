import InvocationWorker from "../runner/browser-worker.ts?worker&inline";
import { analyse } from "../core/analyse.ts";
import { runDiff } from "../core/diff.ts";
import { exportVitest } from "../core/export-vitest.ts";
import { snapshot } from "../core/snapshot.ts";
import type { Finding, Trial } from "../core/types.ts";
import { browserEndpoint } from "../runner/browser-endpoint.ts";
import { workerRunner } from "../runner/worker-runner.ts";
import type { WorkerUpdate } from "./protocol.ts";
import type { FindingDetails, Progress, RunInput, TestExport, TrialGroup, TriedInput } from "./types.ts";

const host = globalThis as unknown as DedicatedWorkerGlobalScope;
const send = (update: WorkerUpdate) => host.postMessage(update);

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function prepare(source: string, field: "before" | "after") {
  try {
    return analyse(source);
  } catch (error) {
    send({ kind: "unsupported-input", field,
      message: `${field.toUpperCase()} code could not be analysed. Check the syntax and provide one self-contained function. ${reason(error)}` });
    return null;
  }
}

function details(finding: Finding, exportName: string | null): FindingDetails {
  if (finding.before.status !== "completed" || finding.after.status !== "completed") {
    throw new Error("The finding has no completed observation");
  }
  const vitest: TestExport = finding.category === "non-deterministic"
    ? { kind: "unavailable", message: "Repeated calls gave different observations. Make the function deterministic, then run again to export a test." }
    : { kind: "available", text: exportVitest(finding, { exportName: exportName ?? "subjectUnderTest" }),
      message: exportName === null
        ? "Export the BEFORE function as subjectUnderTest from ./subject.js, or edit the generated test to use your module and export."
        : `The test expects the ${exportName} export from ./subject.js. Adjust the import to match your module.` };
  return { category: finding.category, reducedInput: snapshot(finding.args), before: finding.before.observation,
    after: finding.after.observation, locallyMinimal: finding.locallyMinimal, vitest };
}

class InvocationDeadline extends Error {}

async function run(input: RunInput) {
  const before = prepare(input.before, "before");
  if (!before) return;
  const after = prepare(input.after, "after");
  if (!after) return;

  const runner = workerRunner(() => browserEndpoint(new InvocationWorker()), { timeoutMs: 500 });
  const byGroup = new Map<Trial, number>();
  const tried: Trial[] = [];
  let pending: TriedInput[] = [];
  let generatedChecked = 0;
  let generatedTotal = 0;
  let phase: Progress["phase"] = "checking";
  let lastUpdate = 0;

  function flush() {
    send({ kind: "progress", progress: { phase, generatedChecked, generatedTotal }, trials: pending });
    pending = [];
    lastUpdate = performance.now();
  }

  try {
    const result = await runDiff(before, after, runner, { seed: input.seed, maxCases: input.cases }, {
      onPhase(next, total) {
        phase = next;
        generatedTotal = total;
        flush();
      },
      onTrial(trial) {
        tried.push(trial);
        pending.push({ input: snapshot(trial.args), result: trial.category === "same" ? "same" : "different",
          category: trial.category, group: { kind: "category", category: trial.category } });
        if (phase === "checking") generatedChecked++;
        if (trial.category === "timeout") throw new InvocationDeadline();
        if (tried.length === 1 || pending.length >= 16 || performance.now() - lastUpdate >= 50) flush();
      },
      onGroup(index, category, matches) {
        for (const trial of tried) {
          if (trial.category === category && !byGroup.has(trial) && matches(trial.args)) byGroup.set(trial, index);
        }
      },
    });
    const trialGroups = result.trials.map((trial): TrialGroup => {
      const index = byGroup.get(trial);
      return index === undefined ? { kind: "category", category: trial.category } : { kind: "finding", index };
    });
    const findings = result.findings.map((finding) => details(finding, before.exportName));
    send({ kind: "complete", generatedCases: result.generatedCases, trialGroups, findings,
      groups: result.groups.map(({ category, predicate, matchingTrials }) => ({ category, predicate, matchingTrials })) });
  } catch (error) {
    if (pending.length) flush();
    if (error instanceof InvocationDeadline) {
      send({ kind: "error", code: "timeout",
        message: "A function call took too long and was stopped. Check for an endless loop or a promise that never finishes, then run again." });
    } else {
      send({ kind: "error", code: "execution",
        message: `The comparison could not finish. Check that both functions can run on their own and return or throw values the app can record, then try again. ${reason(error)}` });
    }
  } finally {
    await runner.close();
  }
}

host.addEventListener("message", (event: MessageEvent<RunInput>) => { void run(event.data); }, { once: true });
