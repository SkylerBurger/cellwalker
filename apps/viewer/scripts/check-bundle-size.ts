// Bundle-size budget check for the viewer. Run after `pnpm build`.
//
// Measures the gzip size (level 9) of the built JS + CSS in dist/assets.
// The service worker, workbox runtime, HTML, icons and manifest are excluded.

import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import zlib from "node:zlib";

// 63.1 KB gzip (63,100 bytes), raised from 60 KB in CW-104 for the "Go to page"
// dialog, from 62 KB in CW-47 for the sample comic, and from 63 KB in PW-176 for
// the look of the settings. A big jump usually means the ZIP writer
// (`openWritableCbz`) or full `zod` got into the viewer.
export const BUDGET_BYTES = 63_100;

export interface FileSize {
  file: string;
  bytes: number;
}

export interface Measurement {
  files: FileSize[];
  total: number;
}

export function measureBundle(distDir: string): Measurement {
  const assetsDir = path.join(distDir, "assets");
  if (!fs.existsSync(assetsDir)) {
    throw new Error(`${assetsDir} does not exist; run \`pnpm build\` first`);
  }
  const names = fs
    .readdirSync(assetsDir)
    .filter((n) => n.endsWith(".js") || n.endsWith(".css"))
    .sort();
  if (!names.some((n) => n.endsWith(".js"))) {
    throw new Error(
      `${assetsDir} contains no .js files; the build looks broken`,
    );
  }
  const files = names.map((file) => ({
    file,
    bytes: zlib.gzipSync(fs.readFileSync(path.join(assetsDir, file)), {
      level: 9,
    }).length,
  }));
  return { files, total: files.reduce((sum, f) => sum + f.bytes, 0) };
}

export function checkBudget(total: number, budget: number) {
  return { ok: total <= budget, percent: (total / budget) * 100 };
}

function kb(bytes: number): string {
  return (bytes / 1000).toFixed(1);
}

function main(): number {
  // `--budget=<bytes>` overrides the budget (used to exercise the failure path).
  const arg = process.argv.find((a) => a.startsWith("--budget="));
  const budget = arg ? Number(arg.slice("--budget=".length)) : BUDGET_BYTES;
  if (!Number.isFinite(budget) || budget <= 0) {
    console.error(`invalid budget: ${arg}`);
    return 1;
  }
  const distDir = path.resolve(
    path.dirname(url.fileURLToPath(import.meta.url)),
    "../dist",
  );
  let m: Measurement;
  try {
    m = measureBundle(distDir);
  } catch (e) {
    console.error(`viewer bundle: ${(e as Error).message}`);
    return 1;
  }
  for (const f of m.files) console.log(`  ${f.file}: ${kb(f.bytes)} KB gzip`);
  const { ok, percent } = checkBudget(m.total, budget);
  console.log(
    `viewer bundle: ${kb(m.total)} KB gzip of ${kb(budget)} KB budget (${percent.toFixed(1)}%)`,
  );
  if (!ok)
    console.error(`viewer bundle is over budget by ${kb(m.total - budget)} KB`);
  return ok ? 0 : 1;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)
) {
  process.exitCode = main();
}
