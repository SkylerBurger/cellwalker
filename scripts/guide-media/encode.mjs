// Saves pictures and clips with ffmpeg.
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export function checkFfmpeg() {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
  } catch {
    throw new Error("ffmpeg is missing. Install it first, then try again.");
  }
}

async function ffmpeg(input, before, after) {
  const job = run("ffmpeg", [
    "-v",
    "error",
    "-y",
    ...before,
    "-i",
    "-",
    ...after,
  ]);
  // A failure shows up as ffmpeg's own message, not as a broken pipe.
  job.child.stdin.on("error", () => {});
  job.child.stdin.end(input);
  await job;
}

export const saveWebp = (file, image) =>
  ffmpeg(image, [], ["-c:v", "libwebp", "-quality", "80", file]);

export const saveJpeg = (file, image) =>
  ffmpeg(image, [], ["-vf", "scale=320:-1:flags=lanczos", "-q:v", "3", file]);

const stream = (fps) => ["-f", "image2pipe", "-framerate", String(fps)];

export const saveMp4 = (file, { frames, fps }) =>
  ffmpeg(Buffer.concat(frames), stream(fps), [
    ...["-c:v", "libx264", "-preset", "slow", "-crf", "24"],
    ...["-pix_fmt", "yuv420p", "-movflags", "+faststart", file],
  ]);

// 96 colors look the same as 256 here, and save a quarter of the size.
export const saveGif = (file, { frames, fps }) =>
  ffmpeg(Buffer.concat(frames), stream(fps), [
    "-filter_complex",
    "scale=320:-1:flags=area,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=none:diff_mode=rectangle",
    file,
  ]);
