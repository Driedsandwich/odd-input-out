# Verification results

Verified a clean copy with Node v22.24.0 and npm 11.20.0. The delivered project contains source, tests, documentation, and the lockfile.

| Command | Final result |
| --- | --- |
| `node --version` | Node v22.24.0 |
| `npm --version` | npm 11.20.0 |
| `npm ci --no-audit --no-fund` | Exit 0, 38 packages installed |
| `npm run typecheck` | Exit 0, zero diagnostics |
| `npm test` | Exit 0, 4 files passed, 32 tests passed, 0 failed, 0 skipped |
| `npm run build` | Exit 0 |
| `npm ls --omit=dev --all` | Exit 0, one runtime dependency and zero runtime transitive dependencies |
| `npm install --no-save --package-lock=false --no-audit --no-fund playwright@1.66.1` | Exit 0 |
| `npx playwright install chromium` | Exit 0 |
| `node test/browser-smoke.mjs` | Exit 0, 4 browser checks passed, 0 failed |

The Vitest suite covered all eight sample pairs, including both equivalent refactors, and checked the results against an independent eight-row Boolean truth table. The generated regression was executed in two separate Vitest runs. BEFORE had one pass and exit 0. AFTER had one assertion failure and exit 1, which was the expected result. The first full development run passed 30 tests and failed 2. The fixes separated mutation classification from numeric return differences and improved numeric reduction. The final full run passed all 32 tests.

## Built CLI smoke test

The following commands ran in the clean verification copy. The CLI returned exit 1 and all three smoke assertions passed.

```bash
node dist/cli.js --json --cases 12 <(printf '%s\n' 'export const f = (x: number) => x < 0;') <(printf '%s\n' 'export const f = (x: number) => false;') > cli-smoke.json
cli_status=$?
node --input-type=module -e 'import assert from "node:assert/strict"; import { readFileSync } from "node:fs"; const result = JSON.parse(readFileSync("cli-smoke.json", "utf8")); assert.equal(Number(process.argv[1]), 1); assert.equal(result.status, "ok"); assert(result.findings.some((f) => f.category === "different-return")); console.log("Built CLI smoke passed 3 assertions.");' "$cli_status"
```

## Remaining work

No requested core deliverable is unfinished. Browser verification used Chromium. The supported input and observation models, heuristic coverage, and isolation limits are described in [LIMITS.md](LIMITS.md). UI work is outside this project scope.
