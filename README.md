# Behavioural Diff

Compare two versions of a self-contained JavaScript or TypeScript function on generated inputs. The engine reports observed differences, reduces counterexamples, and can write a Vitest regression asserting the BEFORE behaviour. Analysis, execution, and reporting run locally.

## CLI

Use Node 22.12 or later in the Node 22 series.

```sh
npm ci
npm run build
npm run cli -- before.ts after.ts --json
npm run cli -- before.ts after.ts --json --seed 42 --cases 120 --export-vitest regression.test.ts
```

Use `--subject-module` and `--subject-export` to name the module and callable that the exported test should import. The default module is `./subject.js`, and the CLI defaults to the BEFORE export name. The generated file imports Vitest and `observe` from this package. Build the package before using its default import. For a function with no export, expose it from the test subject and pass that name. The CLI creates a new regression file and refuses to overwrite an existing file. Run `npm run cli -- --help` for the full option list.

| Exit code | Meaning |
| --- | --- |
| 0 | The run completed and found no differences, or help was requested. |
| 1 | The run reported one or more findings, including timeouts or unstable observations. |
| 2 | Argument, source, runner, or file error. |

With `--json`, stdout contains one object. A successful run reports `status: "ok"`, both analyses, the effective parameters, seed, trial counts, and the trials, reduced findings, and groups. The first `generatedCases` trials come from generation. The rest are distinct inputs evaluated during reduction. `testExport` reports whether a requested export was written or unavailable. An error reports `status: "error"` and an error message.

The JSON form of an argument list is a tagged snapshot. For example, passing `-0` and an empty array produces the following value.

```json
{"type":"array","length":2,"entries":[["0",{"type":"number","value":"-0"}],["1",{"type":"array","length":0,"entries":[]}]]}
```

Ordinary booleans, strings, finite numbers other than `-0`, and null are JSON scalars. Tagged records preserve values such as `undefined`, `NaN`, and infinities. Array lengths distinguish holes from present entries. Snapshot references use zero-based object IDs assigned on first encounter during traversal.

## TypeScript API

```ts
import { diff, exportVitest } from "behavioural-diff";
import { createNodeRunner } from "behavioural-diff/node";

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

The built package also exports `createBrowserRunner` from `behavioural-diff/browser`. Import it from a Vite entry point to bundle its module worker. Use a modern browser and a content security policy that permits the worker and dynamic function evaluation.

| Export | Purpose |
| --- | --- |
| `analyse(source)` | Locate the entry function, read parameter shapes, label guesses, collect literals, and transpile a runner program. |
| `generate(before, after, options)` | Produce distinct argument lists in seeded exploration order. |
| `compare(runner, before, after, args, options)` | Compare repeated calls on independent copies and return their observations. |
| `shrink(trial, parameters, evaluate, options)` | Reduce a trial while preserving its category. |
| `group(findings, trials, parameters)` | Group by category and try predicates checked against the observed passing inputs. |
| `exportVitest(finding, options)` | Generate a test asserting the recorded BEFORE outcome and final argument state. |
| `diff(beforeSource, afterSource, runner, options)` | Run the complete pipeline with a caller-owned runner. |
| `observe(callable, args)` and `snapshot(value)` | Capture a call or encode a value with the engine's equality semantics. |

The pipeline uses BEFORE annotations as the input contract and fills an unannotated BEFORE parameter from a corresponding AFTER annotation when available. Each source analysis retains its own `guessed` flags. The generator tries parameter boundaries and single-column variations first, then literals from both sources and nearby values, followed by interleaved seeded random and pairwise cases.

Comparison categories are `same`, `different-return`, `one-throws`, `different-throws`, `different-mutation`, `negative-zero`, `nan`, `timeout`, and `non-deterministic`. The observations expose both outcomes and final argument states. See [LIMITS.md](LIMITS.md) for classification precedence and coverage limits.

## Development

```sh
npm run typecheck
npm test
```

The eight sample pairs and their expected results are in [src/samples/index.ts](src/samples/index.ts). An optional browser smoke test builds a small Vite fixture and exercises the browser worker using a locally installed browser.

```sh
npm run build
npm install --no-save --package-lock=false --no-audit --no-fund playwright@1.66.1
npx playwright install chromium
node test/browser-smoke.mjs
```
