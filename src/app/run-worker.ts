import InvocationWorker from "../runner/browser-worker.ts?worker&inline";
import { analyse } from "../core/analyse.ts";
import { changeKey } from "../core/change.ts";
import { runDiff } from "../core/diff.ts";
import { exportVitest } from "../core/export-vitest.ts";
import { guessedParameters } from "../core/format.ts";
import { snapshot, snapshotKey } from "../core/snapshot.ts";
import type { MergedFinding, Trial } from "../core/types.ts";
import { browserEndpoint } from "../runner/browser-endpoint.ts";
import { workerRunner } from "../runner/worker-runner.ts";
import type { WorkerUpdate } from "./protocol.ts";
import type { FindingDetails, Progress, RunInput, TestExport, TrialGroup, TriedInput } from "./types.ts";

const host = globalThis as unknown as DedicatedWorkerGlobalScope;
const send = (update: WorkerUpdate) => host.postMessage(update);

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function prepare(source: string, field: "before" | "after", functionName: string | undefined) {
  try {
    return analyse(source, functionName);
  } catch (error) {
    send({ kind: "unsupported-input", field,
      message: `${field.toUpperCase()} code could not be analysed. Check the syntax and provide self-contained function code. ${reason(error)}` });
    return null;
  }
}

function details(finding: MergedFinding, exportName: string | null): FindingDetails {
  const vitest: TestExport = finding.category === "timeout"
    ? { kind: "unavailable", message: "A timed-out call cannot be exported as a Vitest regression." }
    : finding.category === "non-deterministic"
    ? { kind: "unavailable", message: "Repeated calls gave different observations. Make the function deterministic, then run again to export a test." }
    : { kind: "available", text: exportVitest(finding, { exportName: exportName ?? "subjectUnderTest" }),
      message: exportName === null
        ? "Export the BEFORE function as subjectUnderTest from ./subject.js, or edit the generated test to use your module and export."
        : `The test expects the ${exportName} export from ./subject.js. Adjust the import to match your module.` };
  return { category: finding.category, reducedInput: snapshot(finding.args), before: finding.before,
    reducedInputCount: finding.reducedInputCount, reducedInputs: finding.reducedInputs.map(snapshot),
    after: finding.after, locallyMinimal: finding.locallyMinimal, vitest };
}

function findingKey(trial: Trial): string {
  return trial.category === "non-deterministic" ? "unstable:" + snapshotKey(trial.args) : changeKey(trial);
}

async function run(input: RunInput) {
  const functionName = input.functionName.trim() || undefined;
  const before = prepare(input.before, "before", functionName);
  if (!before) return;
  const after = prepare(input.after, "after", functionName);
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

  let completion: WorkerUpdate;
  try {
    const result = await runDiff(before, after, runner, {
      seed: input.seed, maxCases: input.cases, maxTwoSidedTimeouts: 4,
    }, {
      onPhase(next, total) {
        phase = next;
        generatedTotal = total;
        flush();
      },
      onTrial(trial) {
        tried.push(trial);
        const result = trial.category === "same" || trial.category === "inconclusive" ? trial.category : "different";
        pending.push({ input: snapshot(trial.args), before: trial.before, after: trial.after, result,
          category: trial.category, findingIndex: null,
          group: { kind: "category", category: trial.category }, ...(trial.reason ? { reason: trial.reason } : {}) });
        if (phase === "checking") generatedChecked++;
        if (tried.length === 1 || pending.length >= 16 || performance.now() - lastUpdate >= 50) flush();
      },
      onGroup(index, category, matches) {
        for (const trial of tried) {
          if (trial.category === category && !byGroup.has(trial) && matches(trial.args)) byGroup.set(trial, index);
        }
      },
    });
    const byFinding = new Map(result.findings.map((finding, index) => [findingKey(finding), index]));
    const trialFindings = result.trials.map((trial) =>
      trial.category === "same" || trial.category === "inconclusive" ? null : byFinding.get(findingKey(trial)) ?? null);
    const trialGroups = result.trials.map((trial): TrialGroup => {
      const index = byGroup.get(trial);
      return index === undefined ? { kind: "category", category: trial.category } : { kind: "finding", index };
    });
    const findings = result.findings.map((finding) => details(finding, before.exportName));
    completion = { kind: "complete", functionName: before.name, generatedCases: result.generatedCases, trialGroups, trialFindings, findings,
      guessedParameters: guessedParameters(result.parameters), timeoutBudgetExhausted: result.timeoutBudgetExhausted,
      groups: result.groups.map(({ category, predicate, matchingTrials }) => ({ category, predicate, matchingTrials })) };
  } catch (error) {
    if (pending.length) flush();
    completion = { kind: "error", code: "execution",
      message: `The comparison could not finish. Check that both functions can run on their own, then try again. ${reason(error)}` };
  } finally {
    await runner.close();
  }
  send(completion);
}

host.addEventListener("message", (event: MessageEvent<RunInput>) => { void run(event.data); }, { once: true });
