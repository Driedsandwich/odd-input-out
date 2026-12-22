# Verification results

Verified with Node 22.24.0, npm 11.20.0 and Playwright 1.66.1.

| Command | Result |
| --- | --- |
| `npm ci --no-audit --no-fund` | Exit 0, 42 packages installed |
| `npm run typecheck` | Exit 0, zero diagnostics |
| `npm test` | Exit 0, 5 files passed, 47 tests passed, 0 failed, 0 skipped |
| `npm run build` | Exit 0 |
| `npm run build:app` | Exit 0, with a Vite bundle-size warning |
| `npm ls --omit=dev --all` | Exit 0, one direct runtime dependency, zero transitive runtime dependencies |
| `npx playwright install chromium` | Exit 0 |
| `node test/browser-smoke.mjs` | Exit 0, 4 runner assertions passed, 0 failed |
| `npm run test:browser` | Exit 0, 7 tests passed, 0 failed, 0 skipped |
| Built CLI with differing functions and `--json --cases 12` | Expected CLI exit 1, 3 smoke assertions passed, 0 failed |

The Vitest total includes 32 existing tests and 15 controller cases. The existing generated-regression test still checks the expected assertion failure against AFTER. The built CLI smoke assertions checked its exit code, its successful JSON report status, and the reported difference category.

The app smoke suite served the production build under a nested directory, disabled networking after load and recorded zero subsequent network requests or page errors. It exercised the opening example, deterministic keyboard reruns, mutation snapshots, test copy and download, progress streaming, cancellation and replacement, no findings, unsupported source, execution errors, and loop recovery.

The main asset is 3.55 MB before compression and approximately 1.00 MB with gzip. It includes the TypeScript compiler and both workers so that comparisons can start after network access ends.

## Remaining work

All requested app and CI configuration changes are complete. Browser execution was verified in Chromium. The visual design remains to be added by the project. The browser and input limits are listed in [LIMITS.md](LIMITS.md).
