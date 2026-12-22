import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { defineConfig } from "vite";

const require = createRequire(import.meta.url);

export default defineConfig({
  base: "./",
  build: { outDir: "dist-app", target: "esnext" },
  plugins: [{
    name: "distribution-notices",
    apply: "build",
    async generateBundle() {
      const [project, typescript, thirdParty] = await Promise.all([
        readFile(new URL("./LICENSE", import.meta.url), "utf8"),
        readFile(require.resolve("typescript/LICENSE.txt"), "utf8"),
        readFile(require.resolve("typescript/ThirdPartyNoticeText.txt"), "utf8"),
      ]);
      this.emitFile({ type: "asset", fileName: "LICENSE.txt", source: project + "\n\nTypeScript\n\n" + typescript });
      this.emitFile({ type: "asset", fileName: "ThirdPartyNoticeText.txt", source: thirdParty });
    },
  }],
});
