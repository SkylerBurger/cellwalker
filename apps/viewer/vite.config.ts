import { defaultClientConditions, defineConfig } from "vite";

export default defineConfig({
  resolve: {
    // Resolve workspace packages to their TypeScript source (no build needed).
    conditions: ["source", ...defaultClientConditions],
  },
  server: { port: 5174, strictPort: true },
  build: { outDir: "dist" },
});
