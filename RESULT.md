# Verification results

## Reproduction and regression coverage

The regression cases ran against the original code before the fixes. The initial unit run had 20 failures and 3 passes. The three passing controls covered the existing array and string reductions and canonical object snapshots. The original browser build passed its seven existing checks and failed the three new page checks. The two-sided timeout check was rerun against the original build with the corrected case-count label and failed at the expected completion assertion.

| Item | Failure reproduced | Passing check |
| --- | --- | --- |
| 1. Async changes | The original comparison classified a synchronous return and an async return as the same. The equivalent synchronous throw and rejection also matched. | Both pairs report `different-async` with the recorded call mode and settled outcome. A custom thenable settles with its original receiver and a single getter read. |
| 2. Worker state | An assignment to `Array.prototype.last` in BEFORE made the call in AFTER succeed. | Node and Chromium report the AFTER throw. The built-in runner closes both workers. |
| 3. Nullish inference | The `pick` diff explored only the nullish branch for `a`. | Both the null and undefined variants find a difference and show the guessed parameter types in the text report. |
| 4. Timeouts | Identical `sumTo` with 12 cases, a 30 ms deadline and shrinking disabled exited 1 with three findings where both sides timed out. With shrinking enabled, the original regression test reached its 15-second CLI deadline. | The same loop comparison reports zero findings and counts the inconclusive inputs. A one-sided timeout retries the pair once. An all-inconclusive run prints its report and exits 2. Chromium continues after the first two-sided timeout and ends the all-timeout run after four such pairs. |
| 5. Text report | The threshold diff omitted the reduced inputs and outcomes and displayed zero matching trials for a group without a predicate. | The report prints each finding's category, input, outcomes and local minimality. A group without a predicate displays its finding count. |
| 6. Reduction | The exponentiation threshold diff returned several finite examples above 1001. | Its single finite reduced example is `[1001]` and is locally minimal. The array and string controls still reduce to `[[-1]]` and `["😀"]`. |
| 7. Unrecordable results | The object returned by `make` ended the run when its function property was snapshotted. | Functions have an opaque tag. The symbol and custom class inputs each receive a reason and the comparison still reaches a later input with a finding. Chromium reports a symbol return as inconclusive and accepts another run. |
| 8. JSON stdout | Setup and invocation logs broke parsing of CLI stdout. | Parsing stdout as a single JSON object succeeds with both logs present in the subject. |
| 9. Existing export | A second write to the same path ended the command with `EEXIST` before reporting the comparison. | The report and finding exit code survive, the export failure includes a reason, and the original file contents match. |
| 10. Function selection and input types | The CLI rejected an ambiguous pair without listing the exports. `any`, `unknown` and `T[]` failed analysis. Unsupported type errors omitted the parameter name. | The CLI and page select the requested export, guessed input shapes retain array structure, and errors for `Record<string, number>`, `Date` and callbacks identify the parameter. |

The property-order regression checks that an order-only change remains `same`, with one CLI text notice when order differs and zero notices when it matches. The eight bundled samples go through generation, execution and reduction. The tests pin six reduced examples and two runs with no findings.

## Existing checks updated

- The browser test formerly named “stops a looping function, preserves the timed-out input, and supports a following run” now asserts a one-sided timeout finding, the retained input and recovery.
- “explains an execution error and supports correcting the input” now uses a module setup failure. A separate browser test covers the old symbol input and its new inconclusive result.
- The controller tests “streams ordered attempts, finalizes groups, and exposes a selected finding in serialisable state” and “publishes no finding and repeats with the exact same request” now expect the inconclusive count in the summary. The finding fixture uses runner outcomes so a finding can carry a timed-out side.
- Previously generated Vitest files can still use the two-argument `observe` helper. New exports opt in to asserting the call mode as well.

## Final checks

| Command | Result |
| --- | --- |
| `npm run typecheck` | Exit 0, zero diagnostics |
| `npm test` | Exit 0, 6 files passed, 80 tests passed, 0 failed, 0 skipped |
| `npm run build` | Exit 0 |
| `npm run build:app` | Exit 0, with the Vite bundle-size warning |
| `node test/browser-smoke.mjs` | Exit 0, 4 assertions passed, 0 failed |
| `npm run test:browser` | Exit 0, 11 tests passed, 0 failed, 0 skipped |

The generated Vitest regression also passed on BEFORE and produced the expected assertion failure on AFTER. The app smoke suite observed zero requests after initial load and zero page errors.

## Default-run timing

Five interleaved runs per version on the bundled shipping sample, using the default seed, case count, deadline and reduction budget. The CLI measurement includes process startup and worker shutdown. The Chromium measurement starts at navigation and ends when the first result appears on the local static build. These timings include worker startup and vary with scheduling.

| Default entry point | Before | After |
| --- | --- | --- |
| Built CLI on Node 22.24.0 | 0.59 s median, 0.56–0.65 s range | 0.57 s median, 0.57–0.69 s range |
| Chromium via Playwright 1.66.1 | 0.389 s median, 0.315–0.486 s range | 0.391 s median, 0.315–0.523 s range |
