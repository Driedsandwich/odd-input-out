# Odd Input Out

Find the input where a harmless-looking rewrite behaves differently.

**Try it in your browser: https://driedsandwich.github.io/odd-input-out/** (no account, nothing to install)

Built during GenHacks 2026.

Compare two versions of a self-contained JavaScript or TypeScript function on generated inputs. The engine reports observed differences, reduces counterexamples, and can write a Vitest regression asserting the BEFORE behaviour. Analysis, execution, and reporting run locally.

## Browser app

```sh
npm ci
npm run build:app
```

Serve the contents of `dist-app` from any directory on a static site. Open the directory URL with its trailing slash. The build uses relative asset URLs and includes the engine, workers and examples. Once the page has loaded, the app makes no network requests. Code runs in the visitor's own browser. Run only code you trust.

The first example runs when the page opens. Each example button loads and runs its pair. Edit either version, the seed, or the case count, then choose **Run comparison**. Enter a Function name to select the same named export in both versions. The default seed is 0 and the default budget is 40 generated cases. The same code and settings repeat the same inputs for deterministic functions. The list shows all distinct classified inputs in order, including inputs tried during reduction.

Select a finding to see a readable reduced call, the number of distinct reduced inputs it represents, local minimality, both outcomes, and any changes to arguments on each side. The page shows the guessed parameter types used for generation. Where a Vitest test is available, copy it or download it as `regression.test.ts`. The test asserts the captured BEFORE behaviour. Follow the on-page instructions to provide the subject module and export.

The unstyled reference page binds to the framework-free controller in [src/app](src/app). Use `createBrowserController()` from a Vite entry point to access `getState()`, `subscribe(listener)` and the typed actions. The state is JSON serialisable and uses the engine's tagged snapshots for inputs and observations, including a finding's `reducedInputs`. Subscribing immediately delivers the current state and returns an unsubscribe function. `loadExample(id)` runs the example, `run()` starts a fresh comparison, and `edit(field, value)` or `cancel()` clears the current run. Set the export with `edit("functionName", name)`. A replacement screen can call `loadExample(examples[0].id)` to start with the same example.

During a run, `trials` grows in batches and each trial belongs to its category. When grouping finishes, a trial that matches a finding group carries its index into `groups`. A trial matching several groups uses the first one. Trials without a finding group retain their category. A result exposes the findings and the selected finding index. The `no-finding` and `inconclusive` states include the count sentence and tried-input evidence. The `inconclusive` count includes inputs that timed out on both sides and inputs whose results could not be recorded. The page stops scheduling new attempts after four two-sided timeouts and reports the budget limit.

## CLI

Use Node 22.12 or later in the Node 22 series.

```sh
npm ci
npm run build
npm run cli -- before.ts after.ts --json
npm run cli -- before.ts after.ts --function charge --json --seed 42 --cases 120 --export-vitest regression.test.ts
```

Use `--function NAME` to select an export from both versions. Analysis lists the available exports when it needs a selection or the requested export is missing. Use `--subject-module` and `--subject-export` to name the module and callable that the exported test should import. The default module is `./subject.js`, and the CLI defaults to the BEFORE export name. The generated file imports Vitest and `observe` from this package. Build the package before using its default import. For a function with no export, expose it from the test subject and pass that name. The CLI creates a regression file exclusively. If the export cannot be written, the CLI keeps the comparison report and includes the reason for the export failure. Run `npm run cli -- --help` for the full option list.

| Exit code | Meaning |
| --- | --- |
| 0 | At least one comparison completed with no findings, or help was requested. |
| 1 | The run reported one or more findings, including confirmed one-sided timeouts or unstable observations. |
| 2 | Every input was inconclusive, or an argument, source, or runner error interrupted the comparison. |

The text report includes guessed parameter types, reduced calls such as `top([0, 1])`, readable outcomes, changed arguments such as `argument 1 became [1, 0]`, local minimality, and the number of inconclusive trials. It distinguishes values such as `-0`, `NaN`, `undefined`, and `<hole>` even in nested values. Each finding shows the number of distinct reduced inputs it represents. A group with a predicate reports how many trials match it. A group without a predicate reports its number of findings. Group predicates use original inputs as well as reduced inputs as evidence. If an observed return used a different object property order, the text report mentions the ignored difference once.

Stable findings merge only when their categories, observed call modes, outcome kinds and types, thrown values, and operations at changed result and argument paths match.

For example, reordering the first argument on the same side is one operation across different array values, while reordering the second argument or overwriting elements is a different operation. Thrown errors use their captured name, exact message, cause, and data. Changed numbers distinguish finite increases and decreases, signed-zero changes, and transitions involving NaN or infinity. The representative is chosen for readability.

With `--json`, stdout contains one object. Subject stdout is discarded by the Node runner. The report includes status, both analyses, the effective parameters, seed, the `inconclusive` count, and the trials, reduced findings, and groups. Each finding retains `args` for the chosen example and adds `reducedInputCount` and `reducedInputs`, a list of distinct tagged argument lists with the representative first. The first `generatedCases` trials come from generation. The rest are distinct inputs evaluated during reduction. A run with exclusively inconclusive trials reports `status: "inconclusive"` and an explanation. A completed comparison with at least one classified input reports `status: "ok"`. An error that interrupts comparison reports `status: "error"` and an error message. `testExport` reports whether a requested export was written or unavailable.

The JSON form of an argument list is a tagged snapshot. For example, passing `-0` and an empty array produces the following value.

```json
{"type":"array","length":2,"entries":[["0",{"type":"number","value":"-0"}],["1",{"type":"array","length":0,"entries":[]}]]}
```

Ordinary booleans, strings, finite numbers other than `-0`, and null are JSON scalars. Tagged records preserve values such as `undefined`, `NaN`, and infinities. A function is represented by `{"type":"function"}`, with alias references where observable in the same snapshot. Array lengths distinguish holes from present entries. Snapshot references use zero-based object IDs assigned on first encounter during traversal.

## TypeScript API

```ts
import { diff, exportVitest } from "odd-input-out";
import { createNodeRunner } from "odd-input-out/node";

const runner = createNodeRunner();
try {
  const result = await diff(
    "export const charge = (amount: number) => amount < 0 ? 0 : amount;",
    "export const charge = (amount: number) => amount;",
    runner,
    { seed: 42, maxCases: 80 },
  );
  const finding = result.findings.find((item) => item.category === "different-return");
  if (finding) {
    const regression = exportVitest(finding, { exportName: "charge" });
    console.log(regression);
  }
} finally {
  await runner.close();
}
```

The built package also exports `createBrowserRunner` from `odd-input-out/browser`. Import it from a Vite entry point to bundle its module worker. Use a modern browser and a content security policy that permits the worker and dynamic function evaluation.

| Export | Purpose |
| --- | --- |
| `analyse(source, functionName?)` | Locate the entry function, read parameter shapes, label guesses, collect literals, and transpile a runner program. |
| `generate(before, after, options)` | Produce distinct argument lists in seeded exploration order. |
| `compare(runner, before, after, args, options)` | Compare repeated calls on independent copies and return their observations. |
| `shrink(trial, parameters, evaluate, options)` | Reduce a trial while preserving the observed change. |
| `group(findings, trials, parameters)` | Group by category and try predicates checked against the observed passing inputs. |
| `exportVitest(finding, options)` | Generate a test asserting the recorded BEFORE call mode, outcome, and final argument state. |
| `diff(beforeSource, afterSource, runner, options)` | Run the complete pipeline with a caller-owned runner and return merged findings with their distinct reduced inputs. |
| `observe(callable, args, options?)` and `snapshot(value)` | Capture a call or encode a value with the engine's equality semantics. Pass `{ recordThenable: true }` to include the call mode. |

The pipeline uses BEFORE shapes and fills a guessed BEFORE parameter from a corresponding explicit AFTER shape when available. Pass `functionName` to `diff` to select the same export on both sides. Each source analysis retains its own `guessed` flags. The generator tries parameter boundaries and single-column variations first, then literals from both sources and nearby values, followed by interleaved seeded random and pairwise cases.

Comparison categories are `same`, `different-async`, `different-return`, `one-throws`, `different-throws`, `different-mutation`, `negative-zero`, `nan`, `timeout`, `non-deterministic`, and `inconclusive`. Completed observations expose `thenable`, the settled outcome, and final argument state. A comparison uses separate BEFORE and AFTER workers with the built-in runners. Close the caller-owned runner to release both workers. See [LIMITS.md](LIMITS.md) for classification precedence and coverage limits.

## Development

```sh
npm run typecheck
npm test
npm run build
npm run build:app
npx playwright install chromium
node test/browser-smoke.mjs
npm run test:browser
```

The page offers nine sample pairs. Eight, with their expected witness classifications, are in [src/samples/index.ts](src/samples/index.ts), and the ninth, Top scores, is in [src/app/controller.ts](src/app/controller.ts). The pipeline tests also run each full diff and pin a reduced example for every sample with findings. The runner smoke test exercises the published browser API through a Vite fixture. The app smoke test serves the production build from a subfolder, blocks networking after the initial page load and checks both request attempts and application behaviour.
