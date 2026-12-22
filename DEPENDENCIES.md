# Dependencies

| Runtime package | Licence | Use |
| --- | --- | --- |
| TypeScript 5.9.3 | Apache-2.0 | Parse source and transpile subject code. |

The TypeScript package has zero transitive runtime dependencies. The browser build includes it in the bundled comparison worker. The runners use built-in Node or browser APIs.

| Development package | Licence | Use |
| --- | --- | --- |
| TypeScript 5.9.3 | Apache-2.0 | Typechecking and build. |
| Vitest 5.1.2 | MIT | Test runner and generated regression format. |
| Vite 8.4.5 | MIT | Static browser app build, inline workers, and Vitest tooling. |
| Node type declarations 22.20.8 | MIT | Node API declarations. |
| Playwright 1.66.1 | Apache-2.0 | Chromium smoke tests for the browser runner and built app. Included in development installs only. |

The lockfile pins transitive npm dependencies used by development tooling. The static build includes the project and TypeScript licences and the TypeScript third-party notices.
