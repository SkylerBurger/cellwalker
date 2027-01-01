// Retakes the user guide's pictures from the current apps:
//   pnpm guide:media                    all of them
//   pnpm guide:media viewer-page ...    only the ones named
//   pnpm guide:media --no-build ...     from the dist/site already built
import { execFileSync } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { launch, ROOT } from "./site.mjs";
import { stills } from "./stills.mjs";

const MEDIA = path.join(ROOT, "site/guide/media");

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "no-build": { type: "boolean" } },
});
const unknown = positionals.filter((name) => !Object.hasOwn(stills, name));
if (unknown.length > 0) {
  console.error(`No such picture: ${unknown.join(", ")}`);
  console.error(`Choose from: ${Object.keys(stills).join(", ")}`);
  process.exit(1);
}
const names = positionals.length > 0 ? positionals : Object.keys(stills);

try {
  execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
} catch {
  console.error("ffmpeg is missing. Install it first, then try again.");
  process.exit(1);
}

const browser = await launch();
try {
  if (!values["no-build"]) {
    execFileSync("pnpm", ["build:site"], { cwd: ROOT, stdio: "inherit" });
  }
  // Side by side: each picture has its own page, and most of the time is
  // spent waiting for animations.
  await Promise.all(names.map(takeStill));
} finally {
  await browser.close();
}

async function takeStill(name) {
  const png = await stills[name](browser);
  const file = path.join(MEDIA, `${name}.webp`);
  execFileSync(
    "ffmpeg",
    // prettier-ignore
    ["-v", "error", "-y", "-i", "-", "-c:v", "libwebp", "-quality", "80", file],
    { input: png },
  );
  const { size } = await stat(file);
  console.log(`${path.relative(ROOT, file)}  ${Math.round(size / 1024)} KB`);
}
