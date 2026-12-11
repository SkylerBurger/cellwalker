import { defineConfig } from "vitest/config";

export default defineConfig({
  // Resolve workspace packages to their TypeScript source (no build needed).
  // Vitest runs in Node, so the SSR resolver's conditions apply.
  ssr: {
    resolve: {
      conditions: ["source", "module", "node"],
    },
  },
});
