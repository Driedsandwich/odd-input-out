# Dependencies

| Runtime package | Licence | Use |
| --- | --- | --- |
| TypeScript 5.9.3 | Apache-2.0 | Parse source and transpile subject code. |

The TypeScript runtime package has no npm runtime dependencies. The runners use built-in Node or browser APIs.

| Development package | Licence | Use |
| --- | --- | --- |
| TypeScript 5.9.3 | Apache-2.0 | Typechecking and build. |
| Vitest 5.1.2 | MIT | Test runner and generated regression format. |
| Vite 8.4.5 | MIT | Vitest tooling and browser worker bundle verification. |
| Node type declarations 22.20.8 | MIT | Node API declarations. |
| Playwright 1.66.1 | Apache-2.0 | Optional Chromium smoke test, installed separately. |

The lockfile pins transitive npm dependencies used by development tooling. Installed packages carry their upstream licence files.
