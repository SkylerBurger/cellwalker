import { defineConfig } from "vitest/config";

export default defineConfig({
  // Vitest blanks stylesheets unless told; index.css.test.ts reads this one.
  test: { css: { include: [/src\/index\.css/] } },
  // Resolve workspace packages to their TypeScript source (no build needed).
  // Vitest runs in Node, so the SSR resolver's conditions apply.
  ssr: {
    resolve: {
      conditions: ["source", "module", "node"],
    },
  },
});
