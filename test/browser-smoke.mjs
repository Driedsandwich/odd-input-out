import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { chromium } from "playwright";

const root = await mkdtemp(fileURLToPath(new URL("./browser-smoke-", import.meta.url)));
let browser;
let server;
try {
  await writeFile(join(root, "index.html"), '<!doctype html><script type="module" src="./smoke.js"></script>');
  await writeFile(join(root, "smoke.js"), `
    import { analyse, compare, diff, snapshot } from "behavioural-diff";
    import { createBrowserRunner } from "behavioural-diff/browser";

    const runner = createBrowserRunner({ timeoutMs: 500 });
    try {
      const names = ["fetch", "XMLHttpRequest", "WebSocket", "importScripts", "indexedDB"];
      const probe = analyse("const initial = [" +
        names.map((name) => "typeof " + name).join(",") + "]; export default () => initial;");
      const disabled = await runner.run(probe.program, []);
      const constant = analyse("export default () => 1;");
      const loop = analyse("export default () => { for (;;) {} };");
      const deadline = await compare(runner, constant, loop, [], { timeoutMs: 60 });
      const recovered = await compare(runner, constant, constant, []);
      const report = await diff("export const f = (x: number) => x < 0;",
        "export const f = (x: number) => false;", runner, { maxCases: 20 });
      globalThis.smoke = {
        disabled: disabled.status === "completed" &&
          JSON.stringify(disabled.observation.outcome.value) === JSON.stringify(snapshot(names.map(() => "undefined"))),
        timeout: deadline.category === "timeout" && deadline.after.status === "timeout",
        recovered: recovered.category === "same",
        foundDifference: report.findings.some((finding) => finding.category === "different-return"),
      };
    } catch (error) {
      globalThis.smoke = { error: String(error) };
    } finally {
      await runner.close();
    }
  `);
  await build({ root, configFile: false, logLevel: "silent", build: { target: "esnext" } });
  server = await preview({ root, configFile: false, logLevel: "silent", preview: { port: 0 } });
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => globalThis.smoke !== undefined, undefined, { timeout: 10_000 });
  const result = await page.evaluate(() => globalThis.smoke);
  assert.deepEqual(result, { disabled: true, timeout: true, recovered: true, foundDifference: true });
  console.log("Browser smoke passed 4 assertions.");
} finally {
  await browser?.close();
  if (server) await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
  await rm(root, { recursive: true, force: true });
}
