// Retakes the user guide's pictures and clips from the current apps:
//   pnpm guide:media                    all of them
//   pnpm guide:media viewer-page ...    only the ones named
//   pnpm guide:media --no-build ...     from the dist/site already built
import { execFileSync } from "node:child_process";
import { stat } from "node:fs/promises";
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
const names = positionals.length > 0 ? positionals : all;

checkFfmpeg();
const browser = await launch();
try {
  if (!values["no-build"]) {
    execFileSync("pnpm", ["build:site"], { cwd: ROOT, stdio: "inherit" });
  }
  // Side by side: each has its own page, and most of the time is spent waiting.
  await Promise.all(names.map(capture));
} finally {
  await browser.close();
}

async function capture(name) {
  for (const [file, saved] of await save(name)) {
    await saved;
    const { size } = await stat(file);
    console.log(`${path.relative(ROOT, file)}  ${Math.round(size / 1024)} KB`);
  }
}

/** Takes one picture or clip, and returns its files as they are written. */
async function save(name) {
  if (name in stills) {
    const file = path.join(MEDIA, `${name}.webp`);
    return [[file, saveWebp(file, await stills[name](browser))]];
  }
  const clip = await clips[name](browser);
  console.log(`${name}: ${(clip.frames.length / clip.fps).toFixed(1)} seconds`);
  // On the landing page and in the README as well, where a video won't play.
  if (name === "guided-playback") {
    const gif = path.join(SITE, `${name}.gif`);
    const still = path.join(SITE, `${name}-still.jpg`);
    return [
      [gif, saveGif(gif, clip)],
      [still, saveJpeg(still, clip.still)],
    ];
  }
  const video = path.join(MEDIA, `${name}.mp4`);
  const poster = path.join(MEDIA, `${name}-poster.webp`);
  return [
    [video, saveMp4(video, clip)],
    [poster, saveWebp(poster, clip.still)],
  ];
}
