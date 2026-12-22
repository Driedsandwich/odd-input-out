#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { diff, exportVitest, snapshot } from "./core/index.ts";
import type { DiffResult, Trial } from "./core/index.ts";
import { createNodeRunner } from "./runner/node.ts";

const usage = `Usage: behavioural-diff BEFORE AFTER [options]

  --json                     Print one JSON object
  --seed N                   Unsigned 32-bit seed (default 0)
  --cases N                  Maximum generated inputs (default 120)
  --timeout-ms N             Per-invocation deadline (default 100)
  --repetitions N            Observations per implementation (default 2)
  --shrink-budget N          Candidate evaluations per reduction (default 80)
  --export-vitest FILE       Write a regression for the first eligible finding
  --subject-module SPECIFIER Import used by the generated test (default ./subject.js)
  --subject-export NAME      Callable export used by the test
  --help                     Show command usage

Exit codes: 0 no findings, 1 findings, 2 command or execution error.`;

function integer(name: string, value: string | undefined, min: number, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < min || number > max) {
    throw new Error("Invalid value for --" + name);
  }
  return number;
}

function trialJSON(trial: Trial) {
  return { ...trial, args: snapshot(trial.args),
    ...("originalArgs" in trial ? { originalArgs: snapshot(trial.originalArgs) } : {}) };
}

function reportJSON(report: DiffResult) {
  return { ...report, trials: report.trials.map(trialJSON), findings: report.findings.map(trialJSON),
    groups: report.groups.map((group) => ({ ...group, findings: group.findings.map(trialJSON) })) };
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
      const result = await diff(before!, after!, runner, { seed, maxCases, repetitions, maxEvaluations });
      let testExport: { status: "written" } | { status: "unavailable"; reason: string } | null = null;
      if (values["export-vitest"]) {
        const finding = result.findings.find((item) => item.category !== "timeout" && item.category !== "non-deterministic");
        const exportName = values["subject-export"] ?? result.before.exportName;
        if (finding && exportName !== null) {
          await writeFile(values["export-vitest"], exportVitest(finding, {
            exportName, subjectModule: values["subject-module"] ?? "./subject.js",
          }), { flag: "wx" });
          testExport = { status: "written" };
        } else {
          testExport = { status: "unavailable", reason: finding ? "Specify a callable --subject-export" : "No eligible stable finding" };
        }
      }
      if (values.json) printJSON({ status: "ok", seed, ...reportJSON(result), testExport });
      else {
        console.log(`${result.findings.length} reduced findings from ${result.generatedCases} generated inputs (${result.trials.length} total).`);
        for (const group of result.groups) console.log(`${group.category} | ${group.predicate ?? "no separating predicate"} | ${group.matchingTrials} matching trials`);
        if (testExport?.status === "written") console.log("Vitest regression written.");
        if (testExport?.status === "unavailable") console.log(testExport.reason);
      }
      return result.findings.length ? 1 : 0;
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
