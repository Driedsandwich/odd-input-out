# Verification results

## Odd Input Out interface

| Check | Passed | Failed |
| --- | ---: | ---: |
| Strict typecheck | 1 | 0 |
| Unit tests across 8 suites | 104 | 0 |
| TypeScript build | 1 | 0 |
| Production browser build | 1 | 0 |
| Browser app tests | 17 | 0 |
| Browser runner smoke assertions | 4 | 0 |

All checks ran with Node.js 22.24.0. The production build emitted the existing chunk-size warning for the bundled browser script. The browser app suite recorded zero requests after initial load and zero page errors.

The first full unit run passed all 104 tests. Three subsequent full runs finished with 102, 101 and 102 passes because existing CLI tests hit the five-second test deadline. A focused rerun passed all five CLI tests that had timed out across those runs, using the same deadlines and allowing retries.

The first example tried 200 distinct inputs and found one difference. With an empty cart, Before returned `0` and After threw `TypeError`.

Across five fresh Chromium loads, the finding appeared a median of 0.68 seconds after comparison started (0.53 to 0.88 seconds). The full field was visible after a median of 1.00 second. Measured from navigation, the same runs took a median of 1.19 seconds to the finding and 1.48 seconds to the complete field. The separate capture batch took 1.35 to 2.12 seconds from navigation to the finding.

The browser tests exercise reduced motion, forced colours, keyboard and pointer inspection, the single selection ring, the connector, the editable source marks and the export disclosure. Changed lines are aligned in both source boxes. For edits beyond the alignment budget, the highlight covers the changed span between common leading and trailing lines.

The Top scores capture shows a selected trial, `top([0, -1, 0])`, where both versions returned `[0, 0]` and After reordered the argument to `[0, 0, -1]`. The panel shows the reduced representative and all 333 trials grouped into that finding.

### Screenshot review

The first captures showed a kink at the desktop panel edge, uneven mobile toolbar controls and an export footer that pushed the source below the 720 px frame. The connector now uses a straight approach when the selected row aligns with the panel. The mobile controls share a height, and the compact export disclosure leaves the start of the changed source visible in the first desktop view. The interaction capture shows the selected trial and its argument change alongside the reduced finding.

| Capture | Dimensions |
| --- | --- |
| [First view](shots/first-view-1280x720.png) | 1280 × 720 |
| [Full desktop page](shots/full-page-1280.png) | 1280 × 857 |
| [Full mobile page](shots/mobile-390.png) | 390 × 1584 |
| [Top scores interaction](shots/top-scores-interaction.png) | 1280 × 960 |

## Earlier engine verification

The new regression suite ran against the original code before implementation. It produced 15 failures and 6 passes across 21 tests. The browser baseline produced 11 passes and 1 failure after installing Chromium. The new browser check found 15 options where it expected 1. A follow-up decimal test failed with `0.6500000000000001` before extending the decimal search. All 22 focused checks passed after the fixes.

| Item | Original failure | Passing check |
| --- | --- | --- |
| Number reduction | Direct `top` probes retained `5e-324` and `7.940933880509067e-24`. The full report also included large-magnitude inputs. | Both direct inputs reduce to `[[0, 1]]`. The full run retains only `[[0, 1]]` and `[[-1, 0]]` as reduced inputs. The follow-up decimal reduces to `[0.7]`. |
| Merge and preserve independent changes | `top` reported 15 findings and `first-priority` reported 13. Checks for distinct argument writes, thrown messages and classes, result types, and reorder versus overwrite failed. Pagination reduced some observations to a different numeric transition. | Each sort reports 1 finding with 2 reduced inputs. Pagination reports the 7 transition kinds below. Independent writes, throws, and result types remain separate. JSON includes the tagged evidence and its count. |
| Readable reporting | The CLI printed tagged objects for outcomes and post-call arguments. The nested return test could not find the readable call or values. | The CLI and page show `top([0, 1])`, both returns as `[1, 0]`, and `argument 1 became [1, 0]` for BEFORE. Nested holes, explicit `undefined`, `-0`, `NaN`, and infinity are distinct in text. |

The standalone `top` probe at `Number.MAX_VALUE` already reduced to `1`. The exact NaN, infinity, and signed-zero input checks and both equivalent rewrites also passed on the original code. These cases received no case-specific changes.

## Bundled samples

The default CLI ran all eight samples with seed 0 and a 120-case budget. The pipeline tests also ran each pair with seed 51 and a 90-case budget and checked its documented witness and expected category.

| Sample | Original findings | Final findings | Final representative |
| --- | ---: | ---: | --- |
| `shipping-total` | 1 | 1 | `shippingTotal([])`, `one-throws` |
| `service-fee` | 1 | 1 | `serviceFee(5000)`, `different-return` |
| `label-initial` | 1 | 1 | `labelInitial("😀")`, `different-return` |
| `first-priority` | 13 | 1 | `firstPriority([0, -1])`, `different-mutation`, 2 reduced inputs |
| `round-offset` | 1 | 1 | `roundOffset(-0)`, `negative-zero` |
| `require-reference` | 1 | 1 | `requireReference("")`, `different-throws` |
| `active-tags` | 0 | 0 | All evaluated inputs matched |
| `normalise-label` | 0 | 0 | All evaluated inputs matched |

The page adds a ninth pair, Top scores, which sorts a copy before the edit and the caller's list after it. The browser smoke test opens it and checks its finding.

## Reported pairs at 120 cases

The in-place and copied descending sorts went from 15 findings across 960 tried inputs to 1 finding across 454. The representative is `top([0, 1])` and the count of distinct reduced inputs is 2. The copied and in-place default sorts in `first-priority` went from 971 tried inputs to 498.

The five original pagination witnesses show three transition kinds. `[0, 0]` shows finite to infinite and `[1, 0]` shows infinite to NaN. `[0, NaN]`, `[0, Infinity]`, and `[0, -Infinity]` all show finite to NaN. Other generated inputs had four more transition kinds that the original reducer folded into these cases.

| Final call | BEFORE | AFTER | Category | Distinct reduced inputs |
| --- | --- | --- | --- | ---: |
| `pages(0, 0)` | `1` | `-Infinity` | `different-return` | 1 |
| `pages(1, 0)` | `Infinity` | `NaN` | `nan` | 1 |
| `pages(0, 1)` | `1` | `0` | `different-return` | 2 |
| `pages(0, -1)` | `1` | `2` | `different-return` | 1 |
| `pages(NaN, 0)` | `1` | `NaN` | `nan` | 4 |
| `pages(0.5, 0)` | `Infinity` | `-Infinity` | `different-return` | 1 |
| `pages(1, 5e-324)` | `Infinity` | `0` | `different-return` | 1 |

In the last case, replacing the subnormal divisor with zero changes AFTER to NaN. Ordinary simple positive divisors remove the overflow in BEFORE. The witness retains the subnormal.

## Ten new pairs

Each pair ran through generation, comparison, reduction, and grouping at the default budget. Two additional checks kept different error classes with the same message separate and kept an array reorder separate from an overwrite of the same argument.

| Pair | BEFORE → AFTER | Findings | Verified result |
| --- | --- | ---: | --- |
| Integer edge | Above `10 ** 3`, return `1` → return `2` | 1 | `[1001]`, `different-return` |
| Short decimal | Test `0 < x && x < 0.2` → return `false` | 1 | `[0.1]`, `different-return` |
| NaN input | Test `Number.isNaN(x)` → return `false` | 1 | `[NaN]`, `different-return` |
| Infinite input | Test `x === Infinity` → return `false` | 1 | `[Infinity]`, `different-return` |
| Signed-zero input | Test `Object.is(x, -0)` → return `false` | 1 | `[-0]`, `different-return` |
| Writes different arguments | Return `0` → also append to the selected empty array | 2 | One `different-mutation` for each argument |
| Throws different messages | Return `0` → throw `RangeError("invalid size")` or `RangeError("invalid total")` | 2 | One `one-throws` for each message |
| Returns different types | Return `false` → return `1` or `"yes"` | 2 | One `different-return` for each result type |
| Array sum | Reduce with initial `0` → accumulate with a loop starting at `0` | 0 | All evaluated inputs matched |
| Tuple selection | Index the tuple → destructure the tuple | 0 | All evaluated inputs matched |

## Existing checks updated in this round

- “prints inputs, outcomes, local minimality, and the size of a group without a predicate” now checks the call `f(1001)` and both readable results.
- “loads and computes the first example below a static subfolder, then repeats deterministically by keyboard” and “keeps the subjects in separate workers and displays the differing observations” now assert readable return and throw text.
- “reports a one-sided timeout finding, preserves the timed-out input, and supports a following run” now expects `timed out`. “selects a named function and displays inferred inputs and async outcomes” checks `return` and `fulfilled`.
- “streams ordered attempts, finalizes groups, and exposes a selected finding in serialisable state” and “publishes no finding and repeats with the exact same request” use the completion payload with the function name. The former also checks that the merged evidence survives serialization.

## Final checks for this round

| Command | Result |
| --- | --- |
| `npm run typecheck` | Exit 0, zero diagnostics |
| `npm test` | Exit 0, 7 files passed, 102 tests passed, 0 failed, 0 skipped |
| `npm run build` | Exit 0 |
| `npm run build:app` | Exit 0, with the existing Vite bundle-size warning |
| `node test/browser-smoke.mjs` | Exit 0, 4 assertions passed, 0 failed |
| `npm run test:browser` | Exit 0, 12 tests passed, 0 failed, 0 skipped |

The app smoke run observed zero requests after initial load and zero page errors. The generated Vitest regression still passed on BEFORE and failed as expected on AFTER.

## Default-run timing for this round

Five interleaved runs per version used the default seed and budgets. The CLI numbers on Node 22.24.0 include process startup and worker shutdown. Chromium via Playwright 1.66.1 was timed from navigation until the finding appeared.

| Default run | Original median and range | Final median and range |
| --- | --- | --- |
| CLI, `shipping-total` | 0.675 s (0.580–0.725 s) | 0.656 s (0.577–0.666 s) |
| CLI, `top` | 1.038 s (0.985–1.056 s) | 0.783 s (0.727–0.855 s) |
| Browser, `shipping-total` | 0.356 s (0.330–0.501 s) | 0.325 s (0.322–0.388 s) |

## Previous round

### Reproduction and regression coverage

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

### Existing checks updated

- The browser test formerly named “stops a looping function, preserves the timed-out input, and supports a following run” now asserts a one-sided timeout finding, the retained input and recovery.
- “explains an execution error and supports correcting the input” now uses a module setup failure. A separate browser test covers the old symbol input and its new inconclusive result.
- The controller tests “streams ordered attempts, finalizes groups, and exposes a selected finding in serialisable state” and “publishes no finding and repeats with the exact same request” now expect the inconclusive count in the summary. The finding fixture uses runner outcomes so a finding can carry a timed-out side.
- Previously generated Vitest files can still use the two-argument `observe` helper. New exports opt in to asserting the call mode as well.

### Final checks

| Command | Result |
| --- | --- |
| `npm run typecheck` | Exit 0, zero diagnostics |
| `npm test` | Exit 0, 6 files passed, 80 tests passed, 0 failed, 0 skipped |
| `npm run build` | Exit 0 |
| `npm run build:app` | Exit 0, with the Vite bundle-size warning |
| `node test/browser-smoke.mjs` | Exit 0, 4 assertions passed, 0 failed |
| `npm run test:browser` | Exit 0, 11 tests passed, 0 failed, 0 skipped |

The generated Vitest regression also passed on BEFORE and produced the expected assertion failure on AFTER. The app smoke suite observed zero requests after initial load and zero page errors.

### Default-run timing

Five interleaved runs per version on the bundled shipping sample, using the default seed, case count, deadline and reduction budget. The CLI measurement includes process startup and worker shutdown. The Chromium measurement starts at navigation and ends when the first result appears on the local static build. These timings include worker startup and vary with scheduling.

| Default entry point | Before | After |
| --- | --- | --- |
| Built CLI on Node 22.24.0 | 0.59 s median, 0.56–0.65 s range | 0.57 s median, 0.57–0.69 s range |
| Chromium via Playwright 1.66.1 | 0.389 s median, 0.315–0.486 s range | 0.391 s median, 0.315–0.523 s range |
