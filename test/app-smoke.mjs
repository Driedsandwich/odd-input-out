import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { chromium } from "playwright";

const folder = "/nested/tools/diff/";
const build = new URL("../dist-app/", import.meta.url);
const lateRequests = [];
const pageErrors = [];
let loaded = false;
const server = createServer(async (req, res) => {
  if (loaded) lateRequests.push(req.url);
  const name = req.url === folder ? "index.html" : req.url?.slice(folder.length);
  if (!req.url?.startsWith(folder) || !/^(index\.html|assets\/[\w.-]+\.(?:js|css))$/.test(name ?? "")) {
    res.writeHead(404).end();
    return;
  }
  try {
    const bytes = await readFile(new URL(name, build));
    const contentType = name.endsWith(".html") ? "text/html" : name.endsWith(".css") ? "text/css" : "text/javascript";
    res.writeHead(200, { "Content-Type": contentType }).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});

let browser;
let page;
let status;
let run;
let cancel;
let sourceBefore;
let sourceAfter;
let trials;

before(async () => {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const url = `http://127.0.0.1:${server.address().port}${folder}`;
  browser = await chromium.launch();
  const context = await browser.newContext({ serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"] });
  await context.route(/^https?:/, async (route) => {
    if (loaded || !route.request().url().startsWith(url)) {
      lateRequests.push(route.request().url());
      await route.abort();
    } else {
      await route.continue();
    }
  });
  page = await context.newPage();
  await page.addInitScript(() => {
    const methods = CanvasRenderingContext2D.prototype;
    const { arc, beginPath, clearRect, stroke } = methods;
    let circle;
    methods.clearRect = function (...args) {
      if (this.canvas.id === "trial-plot") window.trialRings = [];
      return clearRect.apply(this, args);
    };
    methods.beginPath = function (...args) {
      if (this.canvas.id === "trial-plot") circle = undefined;
      return beginPath.apply(this, args);
    };
    methods.arc = function (...args) {
      if (this.canvas.id === "trial-plot") circle = args.slice(0, 3);
      return arc.apply(this, args);
    };
    methods.stroke = function (...args) {
      if (this.canvas.id === "trial-plot" && circle) window.trialRings.push(circle);
      return stroke.apply(this, args);
    };
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.setDefaultTimeout(8_000);
  status = page.locator("#run-status");
  run = page.getByRole("button", { name: "Run comparison" });
  cancel = page.getByRole("button", { name: "Cancel comparison", includeHidden: true });
  sourceBefore = page.getByLabel("Before code");
  sourceAfter = page.getByLabel("After code");
  trials = page.locator("#trials > li");
  const response = await page.goto(url, { waitUntil: "load" });
  assert.equal(response.status(), 200, "Serve the built app. Run npm run build:app first.");
  loaded = true;
  await context.setOffline(true);
});

after(async () => {
  await browser?.close();
  if (server.listening) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

async function waitForStatus(text) {
  await status.filter({ hasText: text }).waitFor();
}

async function finishedTrials() {
  const count = Number.parseInt(await status.textContent(), 10);
  await page.waitForFunction((total) => document.getElementById("trials").childElementCount === total, count);
  return trials.allTextContents();
}

async function openDetails(id) {
  const details = page.locator(id);
  const summary = details.locator("summary");
  await summary.waitFor();
  if (await details.getAttribute("open") === null) await summary.press("Enter");
}

async function chooseExample(name) {
  await openDetails("#example-picker");
  await page.getByRole("button", { name, exact: true }).press("Enter");
}

test("loads and computes the first example below a static subfolder, then repeats deterministically by keyboard", async () => {
  await waitForStatus(/inputs tried, 1 differs/);
  assert.match(await sourceBefore.inputValue(), /shippingTotal/);
  assert.match(await sourceAfter.inputValue(), /shippingTotal/);
  assert.equal(await page.locator("#before-outcome").textContent(), "return 0");
  assert.match(await page.locator("#after-outcome").textContent(), /^throw TypeError\(/);
  const summary = await status.textContent();
  const attempts = await finishedTrials();
  assert.equal(attempts.length, Number.parseInt(summary, 10));
  assert.ok(attempts.length >= 200);
  assert.equal(new Set(await trials.locator("code").allTextContents()).size, attempts.length);
  assert.equal(await page.locator("#local-minimality").textContent(), "No simpler input tested kept this difference.");
  assert.match(summary, /No difference found is not a proof/);
  await run.press("Enter");
  await waitForStatus(/inputs tried, 1 differs/);
  assert.equal(await status.textContent(), summary);
  assert.deepEqual(await finishedTrials(), attempts);
});

test("gives Run comparison primary styling and opens export inside the current finding", async () => {
  assert.equal(await page.locator(".button.primary").count(), 1);
  assert.equal(await run.evaluate((button) => button.classList.contains("primary")), true);
  const finding = page.locator("#finding");
  const exportButton = finding.getByRole("button", { name: "Export regression test" });
  const generated = finding.getByLabel("Generated Vitest test");
  assert.equal(await generated.isVisible(), false);
  await exportButton.press("Enter");
  assert.equal(await exportButton.getAttribute("aria-expanded"), "true");
  assert.equal(await generated.isVisible(), true);
  await exportButton.press("Space");
  assert.equal(await exportButton.getAttribute("aria-expanded"), "false");
  assert.equal(await generated.isVisible(), false);
});

test("marks edited code by line while preserving textarea text and following its scroll", async () => {
  const beforeHighlight = page.locator("#before-highlight");
  const afterHighlight = page.locator("#after-highlight");
  assert.equal(await page.locator("#before-changes").textContent(), "Changed line 2");
  assert.match(await beforeHighlight.locator(".changed-line").textContent(), /items\.length/);
  assert.match(await afterHighlight.locator(".changed-line").textContent(), /items\.reduce/);
  const start = "export function f() {\n" + "  // unchanged\n".repeat(16);
  const oldCode = start + "  return 1;\n}";
  const newCode = start + "  return 2;\n}";
  await sourceBefore.fill(oldCode);
  await sourceAfter.fill(newCode);
  assert.equal(await sourceBefore.inputValue(), oldCode);
  assert.equal(await sourceAfter.inputValue(), newCode);
  assert.equal(await sourceBefore.getAttribute("aria-describedby"), "before-changes");
  assert.equal(await beforeHighlight.locator(".changed-line").textContent(), "  return 1;");
  assert.equal(await afterHighlight.locator(".changed-line").textContent(), "  return 2;");
  await sourceBefore.evaluate((field) => { field.scrollTop = field.scrollHeight; });
  await page.waitForFunction(() => {
    const field = document.getElementById("before");
    return field.scrollTop > 0 && field.scrollTop === document.getElementById("before-highlight").scrollTop;
  });
  await sourceBefore.fill(newCode);
  assert.equal(await page.locator("#before-changes").isVisible(), false);
  assert.equal(await beforeHighlight.locator(".changed-line").count(), 0);
  assert.equal(await afterHighlight.locator(".changed-line").count(), 0);
  assert.equal(await sourceBefore.inputValue(), newCode);
  await chooseExample("Empty shopping cart");
  await waitForStatus(/inputs tried, 1 differs/);
});

test("loads the mutation example in one action and copies and downloads its actual test", async () => {
  await chooseExample("Priority list order");
  await waitForStatus(/inputs tried, [1-9]\d* differ/);
  assert.equal(await page.locator("#before-outcome").textContent(), await page.locator("#after-outcome").textContent());
  assert.notEqual(await page.locator("#before-arguments").textContent(), await page.locator("#after-arguments").textContent());
  assert.ok(await trials.filter({ hasText: /different mutation \(group/ }).count());
  await page.getByRole("button", { name: "Export regression test" }).press("Enter");
  const text = await page.getByLabel("Generated Vitest test").inputValue();
  assert.match(text, /firstPriority/);
  await page.getByRole("button", { name: "Copy Vitest test" }).press("Enter");
  await page.getByText("Vitest test copied.", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Vitest test" }).press("Enter");
  const file = await download;
  assert.equal(file.suggestedFilename(), "regression.test.ts");
  assert.equal(await readFile(await file.path(), "utf8"), text);
});

test("reports no finding and unsupported source and keeps labels connected to their error", async () => {
  await chooseExample("Normalising labels");
  await waitForStatus(/No difference found\. .* 0 differ/);
  assert.equal(await page.getByLabel("Finding", { exact: true }).isVisible(), false);
  await sourceBefore.fill("import dep from './dep.js'; export default () => dep;");
  await run.press("Enter");
  await waitForStatus(/BEFORE code could not be analysed/);
  assert.match(await status.textContent(), /self-contained function/);
  assert.equal(await sourceBefore.getAttribute("aria-invalid"), "true");
  assert.equal(await sourceBefore.getAttribute("aria-describedby"), "run-status");
});

test("streams tried inputs during a run and can replace or cancel a running comparison", async () => {
  const slow = "export default async (x: number) => { await new Promise(r => setTimeout(r, 25)); return x; };";
  await sourceBefore.fill(slow);
  await sourceAfter.fill(slow);
  await run.press("Enter");
  await openDetails("#trial-section");
  await trials.first().waitFor();
  assert.equal(await cancel.isEnabled(), true);
  await cancel.press("Enter");
  await waitForStatus(/Comparison cancelled/);
  assert.equal(await trials.count(), 0);

  await run.press("Enter");
  await trials.first().waitFor();
  await chooseExample("Empty shopping cart");
  await waitForStatus(/inputs tried, 1 differs/);
  assert.match(await sourceBefore.inputValue(), /shippingTotal/);
});

test("reports a one-sided timeout finding, preserves the timed-out input, and supports a following run", async () => {
  await sourceBefore.fill("export default () => 1;");
  await sourceAfter.fill("export default () => { for (;;) {} };");
  await run.press("Enter");
  await waitForStatus(/1 input tried, 1 differs/);
  assert.equal(await page.locator("#after-outcome").textContent(), "timed out");
  assert.match(await trials.first().textContent(), /timeout/);
  assert.equal(await cancel.isEnabled(), false);
  await chooseExample("Empty shopping cart");
  await waitForStatus(/inputs tried, 1 differs/);
});

test("explains an execution error and supports correcting the input", async () => {
  await sourceBefore.fill('throw new Error("setup failed"); export default () => 1;');
  await sourceAfter.fill("export default () => 1;");
  await run.press("Enter");
  await waitForStatus(/could not finish/);
  assert.match(await status.textContent(), /BEFORE runner error: setup failed/);
  await sourceBefore.fill("export default () => 1;");
  await run.press("Enter");
  await waitForStatus(/No difference found\. 1 input tried, 0 differ/);
});

test("keeps the subjects in separate workers and displays the differing observations", async () => {
  await sourceBefore.fill("export function f(xs: number[]) { Array.prototype.last = function () { return this.at(-1); }; return xs.last(); }");
  await sourceAfter.fill("export function f(xs: number[]) { return xs.last(); }");
  await run.press("Enter");
  await waitForStatus(/inputs tried, [1-9]\d* differ/);
  assert.match(await page.locator("#before-outcome").textContent(), /^return /);
  assert.match(await page.locator("#after-outcome").textContent(), /^throw TypeError\(/);
});

test("continues past a two-sided timeout and bounds the work for all-timeout input", async () => {
  const mix = "export function f(n: number) { if (Object.is(n, 0)) for (;;) {} return n; }";
  await sourceBefore.fill(mix);
  await sourceAfter.fill(mix);
  await openDetails("#run-settings");
  await page.getByLabel("Number of cases", { exact: true }).fill("4");
  await run.press("Enter");
  await waitForStatus(/No difference found\. 4 inputs tried, 0 differ\. 1 inconclusive/);
  assert.match(await trials.first().textContent(), /both.*timed out/i);

  const loop = "export function f(n: number) { for (;;) {} }";
  await sourceBefore.fill(loop);
  await sourceAfter.fill(loop);
  await page.getByLabel("Number of cases", { exact: true }).fill("40");
  await run.press("Enter");
  await waitForStatus(/All inputs tried were inconclusive.*timeout budget/s);
  assert.equal(await trials.count(), 4);
});

test("selects a named function and displays inferred inputs and async outcomes", async () => {
  await sourceBefore.fill("export const f = (x: any) => x + 1; export const g = () => 0;");
  await sourceAfter.fill("export const f = async (x: any) => x + 1; export const g = () => 0;");
  await page.getByLabel("Function name").fill("f");
  await page.getByLabel("Number of cases", { exact: true }).fill("4");
  await run.press("Enter");
  await waitForStatus(/inputs tried, [1-9]\d* differ/);
  assert.match(await page.locator("#guessed-parameters").textContent(), /x.*number/);
  assert.match(await page.locator("#before-outcome").textContent(), /^return /);
  assert.match(await page.locator("#after-outcome").textContent(), /^fulfilled /);
});

test("reports an unrecordable return as inconclusive and supports correcting the input", async () => {
  await sourceBefore.fill("export default () => Symbol();");
  await sourceAfter.fill("export default () => 1;");
  await page.getByLabel("Function name").fill("");
  await run.press("Enter");
  await waitForStatus(/All inputs tried were inconclusive.*1 inconclusive/);
  assert.match(await trials.first().textContent(), /cannot snapshot.*symbol/i);
  await sourceBefore.fill("export default () => 1;");
  await run.press("Enter");
  await waitForStatus(/No difference found\. 1 input tried, 0 differ/);
});

test("shows one readable merged finding and its reduced input count", async () => {
  await sourceBefore.fill("export function top(xs: number[]): number[] { return xs.sort((a, b) => b - a).slice(0, 2); }");
  await sourceAfter.fill("export function top(xs: number[]): number[] { return [...xs].sort((a, b) => b - a).slice(0, 2); }");
  await page.getByLabel("Number of cases", { exact: true }).fill("120");
  await run.press("Enter");
  await waitForStatus(/inputs tried, [1-9]\d* differ/);
  assert.equal(await page.locator("#selected-finding option").count(), 1);
  assert.match(await page.locator("#selected-finding option").textContent(), /\b\d+ reduced inputs?/);
  assert.equal(await page.locator("#reduced-input").textContent(), "top([0, 1])");
  assert.equal(await page.locator("#before-outcome").textContent(), "return [1, 0]");
  assert.equal(await page.locator("#after-outcome").textContent(), "return [1, 0]");
  assert.equal(await page.locator("#before-arguments").textContent(), "argument 1 became [1, 0]");
});

test("marks every input and lets one tab stop inspect actual trials by pointer and keyboard", async () => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await chooseExample("Empty shopping cart");
  await waitForStatus(/inputs tried, 1 differs/);
  const field = page.getByRole("group", { name: "Trial field" });
  const count = Number.parseInt(await status.textContent(), 10);
  await page.waitForFunction((n) => document.getElementById("trial-plot")?.dataset.visibleTrials === String(n), count);
  assert.equal(await field.getAttribute("tabindex"), "0");
  assert.equal(await field.locator("[tabindex]").count(), 0);
  await field.press("Home");
  assert.equal(await page.locator("#preview-input").textContent(), "shippingTotal([])");
  assert.equal(await page.locator("#preview-before").textContent(), "return 0");
  assert.match(await page.locator("#preview-after").textContent(), /^throw TypeError\(/);
  await field.press("ArrowRight");
  assert.match(await page.locator("#preview-label").textContent(), /^Trial 2 · Same result/);
  assert.equal(await page.locator("#preview-before").textContent(), await page.locator("#preview-after").textContent());
  assert.match(await page.locator("#plot-announcement").textContent(), /Trial 2.*Before:.*After:/);
  const columns = Number(await field.getAttribute("data-columns"));
  const canvas = await field.boundingBox();
  await field.hover({ position: { x: canvas.width / columns / 2, y: 23 } });
  assert.equal(await page.locator("#preview-input").textContent(), "shippingTotal([])");
  await field.press("Enter");
  assert.match(await page.locator("#connector-line").getAttribute("d"), /^M /);
});

test("shows the score reorder once and stays in one column at mobile width in forced colors", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await chooseExample("Top scores");
  await waitForStatus(/inputs tried, [1-9]\d* differ/);
  assert.equal(await page.locator("#selected-finding option").count(), 1);
  assert.equal(await page.locator("#finding-signal").textContent(), "Same return value. An argument changed.");
  assert.equal(await page.locator("#before-outcome").textContent(), await page.locator("#after-outcome").textContent());
  assert.match(await page.locator("#before-arguments").textContent(), /stayed/);
  assert.match(await page.locator("#after-arguments").textContent(), /became/);
  const field = page.locator("#trial-plot");
  const changedLine = page.locator("#before-highlight .changed-line");
  assert.equal(await changedLine.evaluate((line) => getComputedStyle(line).textDecorationLine), "underline");
  const [graph, detail] = await Promise.all([field.boundingBox(), page.locator("#finding").boundingBox()]);
  assert.ok(detail.y >= graph.y + graph.height);
  assert.equal(detail.x, graph.x);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth));
  const attempts = await finishedTrials();
  const matches = attempts.filter((text) => text.startsWith("different mutation"));
  assert.ok(matches.length > 1);
  assert.match(await page.locator("#finding-count").textContent(), new RegExp("^" + matches.length + " trials"));
  const tie = attempts.findIndex((text) => text.startsWith("different mutation") && text.endsWith("[[0, -1, 0]]"));
  assert.ok(tie >= 0);
  await field.press("Home");
  for (let index = 0; index < tie; index++) await field.press("ArrowRight");
  await field.press("Enter");
  assert.equal(await page.locator("#preview-input").textContent(), "top([0, -1, 0])");
  assert.equal(await page.locator("#preview-before").textContent(), "return [0, 0]");
  assert.equal(await page.locator("#preview-after").textContent(), "return [0, 0]\nargument 1 became [0, 0, -1]");
  assert.equal(await page.locator("#reduced-caption").isVisible(), true);
  assert.equal(await field.evaluate((canvas) => getComputedStyle(canvas).outlineStyle), "solid");
});

test("rings only the selected score trial and routes its connector inside the field", async () => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ forcedColors: "none", reducedMotion: "reduce" });
  await chooseExample("Top scores");
  await waitForStatus(/inputs tried, [1-9]\d* differ/);
  const field = page.locator("#trial-plot");
  const attempts = await finishedTrials();
  await page.waitForFunction((count) => document.getElementById("trial-plot").dataset.visibleTrials === String(count), attempts.length);
  const initialRings = await page.evaluate(() => window.trialRings);
  assert.equal(initialRings.length, 1);
  assert.ok(attempts.filter((attempt) => attempt.startsWith("different mutation")).length > 1);
  const columns = Number(await field.getAttribute("data-columns"));
  const selected = attempts.findIndex((attempt) => attempt.startsWith("different mutation") && attempt.endsWith("[[0, -1, 0]]"));
  assert.ok(selected >= 0 && selected < columns);
  await field.press("Home");
  for (let index = 0; index < selected; index++) await field.press("ArrowRight");
  await field.press("Enter");
  await page.waitForFunction(([x, y]) => window.trialRings.some(([nextX, nextY]) => nextX !== x || nextY !== y), initialRings[0]);
  const geometry = await page.evaluate(() => {
    const canvas = document.getElementById("trial-plot");
    const panel = document.getElementById("finding");
    const parent = document.getElementById("result-layout").getBoundingClientRect();
    return {
      ringCount: window.trialRings.length,
      ring: window.trialRings[0],
      path: document.getElementById("connector-line").getAttribute("d"),
      fieldTop: canvas.getBoundingClientRect().top - parent.top + canvas.clientTop,
      fieldBottom: canvas.getBoundingClientRect().bottom - parent.top,
      panelLeft: panel.getBoundingClientRect().left - parent.left,
    };
  });
  assert.equal(geometry.ringCount, 1);
  const [x, y, radius] = geometry.ring;
  const path = /^M ([\d.]+) ([\d.]+) V ([\d.]+) H ([\d.]+)$/.exec(geometry.path);
  assert.ok(path);
  assert.equal(Number(path[1]), x);
  assert.equal(Number(path[2]), geometry.fieldTop + y + radius);
  assert.ok(Number(path[3]) > geometry.fieldTop && Number(path[3]) < geometry.fieldBottom);
  assert.equal(Number(path[4]), geometry.panelLeft);
});

test("makes zero network requests after initial load and has no page errors", () => {
  assert.deepEqual(lateRequests, []);
  assert.deepEqual(pageErrors, []);
});
