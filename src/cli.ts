#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { diff, exportVitest, snapshot } from "./core/index.ts";
import type { DiffResult, MergedFinding, Trial } from "./core/index.ts";
import { argumentChangesText, callText, guessedParameters, outcomeText, reducedInputCountText } from "./core/format.ts";
import { createNodeRunner } from "./runner/node.ts";

const usage = `Usage: behavioural-diff BEFORE AFTER [options]

  --json                     Print one JSON object
  --function NAME            Compare this named export in both files
  --seed N                   Unsigned 32-bit seed (default 0)
  --cases N                  Maximum generated inputs (default 120)
  --timeout-ms N             Per-invocation deadline (default 100)
  --repetitions N            Observations per implementation (default 2)
  --shrink-budget N          Candidate evaluations per reduction (default 80)
  --export-vitest FILE       Write a regression for the first eligible finding
  --subject-module SPECIFIER Import used by the generated test (default ./subject.js)
  --subject-export NAME      Callable export used by the test
  --help                     Show command usage

Exit codes: 0 no findings, 1 findings, 2 all inputs inconclusive or command or execution error.`;

function integer(name: string, value: string | undefined, min: number, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < min || number > max) {
    throw new Error("Invalid value for --" + name);
  }
  return number;
}

function trialJSON({ propertyOrderDiffered: _order, ...trial }: Trial) {
  return { ...trial, args: snapshot(trial.args) };
}

function findingJSON({ originalArgs, reducedInputs, ...finding }: MergedFinding) {
  return { ...trialJSON(finding), ...(originalArgs !== undefined ? { originalArgs: snapshot(originalArgs) } : {}),
    reducedInputs: reducedInputs.map(snapshot) };
}

function reportJSON({ propertyOrderDiffered: _order, ...report }: DiffResult) {
  return { ...report, trials: report.trials.map(trialJSON), findings: report.findings.map(findingJSON),
    groups: report.groups.map((group) => ({ ...group, findings: group.findings.map(findingJSON) })) };
}

function printJSON(value: unknown) {
  console.log(JSON.stringify(value, (_key, item: unknown) =>
    item === undefined || typeof item === "number" && (!Number.isFinite(item) || Object.is(item, -0))
      ? snapshot(item) : item));
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const jsonRequested = argv.slice(0, argv.includes("--") ? argv.indexOf("--") : argv.length).includes("--json");
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        function: { type: "string" },
        help: { type: "boolean", short: "h" },
        seed: { type: "string" },
        cases: { type: "string" },
        "timeout-ms": { type: "string" },
        repetitions: { type: "string" },
        "shrink-budget": { type: "string" },
        "export-vitest": { type: "string" },
        "subject-module": { type: "string" },
        "subject-export": { type: "string" },
      },
    });
    if (values.help) {
      if (values.json) printJSON({ status: "help", usage });
      else console.log(usage);
      return 0;
    }
    if (positionals.length !== 2) throw new Error("Provide BEFORE and AFTER source files. See --help.");
    const seed = integer("seed", values.seed, 0, 0xffffffff) ?? 0;
    const maxCases = integer("cases", values.cases, 1) ?? 120;
    const timeoutMs = integer("timeout-ms", values["timeout-ms"], 1, 2_147_483_647) ?? 100;
    const repetitions = integer("repetitions", values.repetitions, 2) ?? 2;
    const maxEvaluations = integer("shrink-budget", values["shrink-budget"], 0) ?? 80;
    const [before, after] = await Promise.all(positionals.map((file) => readFile(file, "utf8")));
    const runner = createNodeRunner({ timeoutMs });
    try {
      const result = await diff(before!, after!, runner, {
        seed, maxCases, repetitions, maxEvaluations,
        ...(values.function !== undefined ? { functionName: values.function } : {}),
      });
      let testExport: { status: "written" } | { status: "unavailable"; reason: string } | null = null;
      if (values["export-vitest"]) {
        const finding = result.findings.find((item) => item.category !== "timeout" && item.category !== "non-deterministic");
        const exportName = values["subject-export"] ?? result.before.exportName;
        if (finding && exportName !== null) {
          try {
            await writeFile(values["export-vitest"], exportVitest(finding, {
              exportName, subjectModule: values["subject-module"] ?? "./subject.js",
            }), { flag: "wx" });
            testExport = { status: "written" };
          } catch (error) {
            const reason = (error as NodeJS.ErrnoException).code === "EEXIST"
              ? "The file already exists." : error instanceof Error ? error.message : String(error);
            testExport = { status: "unavailable", reason };
          }
        } else {
          testExport = { status: "unavailable", reason: finding ? "Specify a callable --subject-export" : "No eligible stable finding" };
        }
      }
      const allInconclusive = result.trials.length > 0 && result.inconclusive === result.trials.length;
      const message = allInconclusive ? "All inputs were inconclusive." : undefined;
      if (values.json) printJSON({ status: allInconclusive ? "inconclusive" : "ok", seed,
        ...reportJSON(result), testExport, ...(message ? { message } : {}) });
      else {
        const count = result.findings.length;
        console.log(`${count} reduced ${count === 1 ? "finding" : "findings"} from ${result.generatedCases} generated inputs (${result.trials.length} total, ${result.inconclusive} inconclusive).`);
        const guesses = guessedParameters(result.parameters);
        if (guesses.length) console.log("Guessed parameter types — " + guesses.join(", "));
        for (const finding of result.findings) {
          const input = snapshot(finding.args);
          console.log(`${finding.category} | ${callText(result.before.name, input)} | ${reducedInputCountText(finding.reducedInputCount)}`);
          for (const [label, side] of [["Before", finding.before], ["After", finding.after]] as const) {
            console.log(`  ${label} ${outcomeText(side)}`);
            for (const change of argumentChangesText(input, side)) console.log("    " + change);
          }
          console.log(`  Locally minimal | ${finding.locallyMinimal ? "yes" : "no"}`);
        }
        for (const group of result.groups) {
          const count = group.findings.length;
          const evidence = group.predicate ? `${group.matchingTrials} matching trials` : `${count} ${count === 1 ? "finding" : "findings"}`;
          console.log(`${group.category} | ${group.predicate ?? "no separating predicate"} | ${evidence}`);
        }
        const reasons = new Map<string, number>();
        for (const { reason } of result.trials) {
          if (reason) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
        }
        for (const [reason, count] of reasons) console.log(`  ${count} inconclusive | ${reason}`);
        if (result.propertyOrderDiffered) console.log("Object property order differed and was ignored.");
        if (message) console.log(message);
        if (testExport?.status === "written") console.log("Vitest regression written.");
        if (testExport?.status === "unavailable") console.log("Vitest test file was not written. " + testExport.reason);
      }
      return allInconclusive ? 2 : result.findings.length ? 1 : 0;
    } finally {
      await runner.close();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (jsonRequested) printJSON({ status: "error", error: message });
    else console.error(message);
    return 2;
  }
}

process.exitCode = await main();
