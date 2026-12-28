// Run from the repo root, with the viewer's copy of Vite:
//   pnpm --filter @cellwalker/viewer exec vite ../../spikes/library
import { fileURLToPath } from "node:url";

const repo = (path: string) =>
  fileURLToPath(new URL(`../../${path}`, import.meta.url));

export default {
  resolve: {
    // Use the workspace packages' TypeScript source, as the viewer does.
    conditions: ["source", "module", "browser", "development|production"],
    alias: { "@cellwalker/cbz": repo("packages/cbz/src/index.ts") },
  },
  // Relative URLs, and localhost only: a phone connects with `adb reverse`.
  base: "./",
  server: { port: 5190, strictPort: true, fs: { allow: [repo("")] } },
  preview: { port: 5190, strictPort: true },
};
