import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { diff, exportVitest } from "../src/core/index.ts";
import { createNodeRunner } from "../src/runner/node.ts";
import { samples } from "../src/samples/index.ts";

const root = fileURLToPath(new URL("../", import.meta.url));

it("executes a generated Vitest file successfully on BEFORE and gets an assertion failure on AFTER", async () => {
  const sample = samples.find(({ id }) => id === "round-offset")!;
  const runner = createNodeRunner();
  const directory = mkdtempSync(join(root, "test", "regression-"));
  try {
    const report = await diff(sample.before, sample.after, runner, { maxCases: 28 });
    const finding = report.findings.find((item) => item.category === "negative-zero")!;
    expect(finding).toBeDefined();
    const testFile = join(directory, "generated.test.ts");
    const reportFile = join(directory, "report.json");
    const subjectFile = join(directory, "subject.ts");
    writeFileSync(testFile, exportVitest(finding, { exportName: "roundOffset", engineModule: "../../src/core/index.ts" }));
    function runTest(source: string) {
      writeFileSync(subjectFile, source);
      const run = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", relative(root, testFile),
        "--reporter=json", "--outputFile", reportFile], { cwd: root, encoding: "utf8", timeout: 12_000 });
      if (run.error) throw run.error;
      const result = JSON.parse(readFileSync(reportFile, "utf8")) as {
        numPassedTests: number; numFailedTests: number;
        testResults: { assertionResults: { failureMessages: string[] }[] }[];
      };
      return { status: run.status, result };
    }
    expect(runTest(sample.before)).toMatchObject({ status: 0, result: { numPassedTests: 1, numFailedTests: 0 } });
    const after = runTest(sample.after);
    expect(after).toMatchObject({ status: 1, result: { numPassedTests: 0, numFailedTests: 1 } });
    expect(after.result.testResults[0]?.assertionResults[0]?.failureMessages.join(" ")).toMatch(/AssertionError/);
  } finally {
    await runner.close();
    rmSync(directory, { recursive: true, force: true });
  }
}, 30_000);

it("prints JSON and returns all three documented CLI codes", () => {
  const directory = mkdtempSync(join(root, "test", "cli-"));
  try {
    const original = join(directory, "before.ts");
    const amended = join(directory, "after.ts");
    const regression = join(directory, "generated.ts");
    const sample = samples.find(({ id }) => id === "shipping-total")!;
    writeFileSync(original, sample.before);
    writeFileSync(amended, sample.after);
    function cli(args: string[]) {
      const run = spawnSync(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning",
        "src/cli.ts", "--json", ...args], { cwd: root, encoding: "utf8", timeout: 12_000 });
      if (run.error) throw run.error;
      return { status: run.status, output: JSON.parse(run.stdout) as unknown };
    }
    expect(cli([original, original, "--cases", "8"])).toMatchObject({ status: 0, output: { status: "ok", findings: [] } });
    expect(cli([original, amended, "--cases", "8", "--export-vitest", regression])).toMatchObject({
      status: 1, output: { status: "ok", findings: [{ category: "one-throws" }], testExport: { status: "written" } },
    });
    expect(readFileSync(regression, "utf8")).toContain("shippingTotal");
    expect(cli([original, amended, "--cases", "0"])).toMatchObject({ status: 2, output: { status: "error" } });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 30_000);
