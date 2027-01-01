// Retakes the user guide's pictures and clips from the current apps:
//   pnpm guide:media                    all of them
//   pnpm guide:media viewer-page ...    only the ones named
//   pnpm guide:media --no-build ...     from the dist/site already built
import { execFileSync } from "node:child_process";
import { mkdir, rename, stat } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { clips } from "./clips.mjs";
import {
  checkFfmpeg,
  saveGif,
  saveJpeg,
  saveMp4,
  saveWebp,
} from "./encode.mjs";
import { launch, ROOT } from "./site.mjs";
import { stills } from "./stills.mjs";

const SITE = path.join(ROOT, "site");
const MEDIA = path.join(SITE, "guide/media");
// Files are written here, and moved into the site once they are complete.
const UNFINISHED = path.join(ROOT, "dist/guide-media");

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "no-build": { type: "boolean" } },
});
const all = [...Object.keys(stills), ...Object.keys(clips)];
const unknown = positionals.filter((name) => !all.includes(name));
if (unknown.length > 0) {
  console.error(`No such picture or clip: ${unknown.join(", ")}`);
  console.error(`Choose from: ${all.join(", ")}`);
  process.exit(1);
}
// Each name once: two captures of one clip would write the same file.
const names = positionals.length > 0 ? [...new Set(positionals)] : all;

checkFfmpeg();
const browser = await launch();
try {
  if (!values["no-build"]) {
    execFileSync("pnpm", ["build:site"], { cwd: ROOT, stdio: "inherit" });
  }
  // Side by side: each has its own page, and most of the time is spent waiting.
  // One that fails does not stop the others.
  await mkdir(UNFINISHED, { recursive: true });
  const results = await Promise.allSettled(names.map(capture));
  results.forEach(({ status, reason }, i) => {
    if (status === "fulfilled") return;
    process.exitCode = 1;
    console.error(
      `${names[i]} failed, and its files may be out of date:`,
      reason,
    );
  });
} finally {
  await browser.close();
}

async function capture(name) {
  const files = await take(name);
  await Promise.all(
    files.map(async ([file, write]) => {
      const unfinished = path.join(UNFINISHED, path.basename(file));
      await write(unfinished);
      await rename(unfinished, file);
      const { size } = await stat(file);
      console.log(
        `${path.relative(ROOT, file)}  ${Math.round(size / 1024)} KB`,
      );
    }),
  );
}

/** Takes one picture or clip. Returns its files, and how to write each one. */
async function take(name) {
  if (name in stills) {
    const image = await stills[name](browser);
    return [[path.join(MEDIA, `${name}.webp`), (to) => saveWebp(to, image)]];
  }
  const clip = await clips[name](browser);
  console.log(`${name}: ${(clip.frames.length / clip.fps).toFixed(1)} seconds`);
  // On the landing page and in the README as well, where a video won't play.
  if (name === "guided-playback") {
    return [
      [path.join(SITE, `${name}.gif`), (to) => saveGif(to, clip)],
      [path.join(SITE, `${name}-still.jpg`), (to) => saveJpeg(to, clip.still)],
    ];
  }
  return [
    [path.join(MEDIA, `${name}.mp4`), (to) => saveMp4(to, clip)],
    [path.join(MEDIA, `${name}-poster.webp`), (to) => saveWebp(to, clip.still)],
  ];
}
