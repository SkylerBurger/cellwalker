// Writes the sample comics to /samples at the repo root: `pnpm samples`.
// Node 24 runs the TypeScript directly.
import { mkdir, writeFile } from "node:fs/promises";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { makeZip } from "../src/book/test-cbz.ts";
import { buildSamples } from "./build-samples.ts";

const outDir = fileURLToPath(new URL("../../../samples/", import.meta.url));
await mkdir(outDir, { recursive: true });
for (const { fileName, entries } of await buildSamples()) {
  const file = outDir + fileName;
  await writeFile(file, new Uint8Array(await makeZip(entries).arrayBuffer()));
  process.stdout.write(file + "\n");
}
