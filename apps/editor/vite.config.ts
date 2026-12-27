import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  resolve: {
    // Resolve workspace packages to their TypeScript source (no build needed).
    conditions: ["source", ...defaultClientConditions],
  },
  server: { port: 5173, strictPort: true },
  build: {
    outDir: "dist",
    // The licenses of everything bundled, including the Lucide icons.
    license: { fileName: "third-party-licenses.md" },
  },
});
