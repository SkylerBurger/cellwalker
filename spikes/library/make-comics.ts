// Writes a large, repeatable folder of test comics for the library spike
// (CW-143). Needs Node 24 and ffmpeg:
//
//   node spikes/library/make-comics.ts [outDir] [comicCount]
//
// Writes <outDir>/comics (the folder to scan) and <outDir>/expected.json (what
// a correct scan finds). Refuses to write into an existing comics folder.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { makeZip, type ZipEntry } from "./zip.ts";

const outDir = resolve(process.argv[2] ?? join(import.meta.dirname, "out"));
const comicCount = Number(process.argv[3] ?? 300);
if (!Number.isInteger(comicCount) || comicCount < 1) {
  throw new Error("comicCount must be a whole number of at least 1");
}
const comicsDir = join(outDir, "comics");
if (existsSync(comicsDir)) {
  throw new Error(`${comicsDir} already exists; delete it first`);
}

/** Full-size scans for covers; smaller pages inside, to save disk space. */
const COVER = { width: 1988, height: 3056 };
const INNER = { width: 1400, height: 2152 };

/** Draws `count` different images with ffmpeg and returns their bytes. */
function drawImages(
  count: number,
  size: { width: number; height: number },
  extension: "jpg" | "webp" | "png",
): Buffer[] {
  const dir = mkdtempSync(join(tmpdir(), "library-spike-"));
  try {
    // Noise stands in for scan grain. A PNG of noise would be far too large.
    const noise = extension === "png" ? "" : ",noise=alls=9:allf=t";
    execFileSync("ffmpeg", [
      ...["-v", "error", "-f", "lavfi", "-i"],
      `testsrc2=s=${size.width}x${size.height}:r=1,hue=h=n*47${noise}`,
      ...["-frames:v", String(count), "-c:v"],
      ...{
        jpg: ["mjpeg", "-q:v", "5", "-pix_fmt", "yuvj420p"],
        webp: ["libwebp", "-quality", "80"],
        png: ["png"],
      }[extension],
      ...["-f", "image2", join(dir, `%04d.${extension}`)],
    ]);
    return readdirSync(dir)
      .sort()
      .map((name) => readFileSync(join(dir, name)));
  } finally {
    rmSync(dir, { recursive: true });
  }
}

/** Adds a JPEG comment, so that no two comics have the same page bytes. */
function tagJpeg(jpeg: Buffer, comment: string): Buffer {
  const text = Buffer.from(comment, "utf8");
  const marker = Buffer.from([0xff, 0xfe, 0, 0]);
  marker.writeUInt16BE(text.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), marker, text, jpeg.subarray(2)]);
}

function walkthroughFor(coverName: string): Buffer {
  const walkthrough = {
    format: "cellwalker-walkthrough",
    version: "0.1",
    pages: [{ file: coverName, ...COVER }],
    views: [{ pages: [coverName], cells: [] }],
  };
  return Buffer.from(JSON.stringify(walkthrough, null, 2) + "\n");
}

/** Spreads the comics over folders from zero to three levels deep. */
function folderFor(index: number): string {
  const series = `Series ${String(Math.floor(index / 20) + 1).padStart(2, "0")}`;
  const volume = `Volume ${Math.floor((index % 20) / 5) + 1}`;
  switch (Math.floor(index / 20) % 4) {
    case 0:
      return series;
    case 1:
      return join("Publisher A", series);
    case 2:
      return join("Publisher B", series, volume);
    default:
      return index % 20 < 5 ? "" : join("Çomics & más", series);
  }
}

function write(path: string, data: Buffer | string): void {
  const target = join(comicsDir, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
}

console.log("Drawing pages…");
const jpegCovers = drawImages(24, COVER, "jpg");
const webpCovers = drawImages(4, COVER, "webp");
const pngCovers = drawImages(2, COVER, "png");
const innerPages = drawImages(40, INNER, "jpg");
const pick = <T>(items: T[], index: number): T =>
  items[index % items.length] as T;

const comics: {
  path: string;
  pages: number;
  bytes: number;
  walkthrough: boolean;
  compressed: boolean;
  cover: string;
}[] = [];

console.log(`Writing ${comicCount} comics to ${comicsDir}…`);
for (let index = 0; index < comicCount; index++) {
  const number = String(index + 1).padStart(3, "0");
  const path = join(folderFor(index), `Test Comic ${number}.cbz`);
  // 20 to 36 pages, with a 150-page collection now and then.
  const pages = index % 50 === 49 ? 150 : 20 + ((index * 7) % 17);
  const cover = index % 10 === 3 ? "webp" : index % 25 === 6 ? "png" : "jpg";
  const walkthrough = index % 5 === 0;
  const compressed = index % 4 === 1;

  const coverName = `page 001.${cover}`;
  const coverBytes = {
    jpg: tagJpeg(pick(jpegCovers, index), `cover ${number}`),
    webp: pick(webpCovers, index),
    png: pick(pngCovers, index),
  }[cover];
  const entries: ZipEntry[] = [{ name: coverName, data: coverBytes }];
  for (let page = 2; page <= pages; page++) {
    entries.push({
      name: `page ${String(page).padStart(3, "0")}.jpg`,
      data: tagJpeg(pick(innerPages, index + page), `${number}/${page}`),
    });
  }
  if (walkthrough) {
    entries.push({ name: "walkthrough.json", data: walkthroughFor(coverName) });
  }

  const zip = makeZip(entries, compressed);
  write(path, zip);
  comics.push({
    path: path.replaceAll("\\", "/"),
    pages,
    bytes: zip.length,
    walkthrough,
    compressed,
    cover,
  });
}

// Files a scan must report as unreadable, without stopping.
const sound = makeZip([{ name: "1.jpg", data: pick(innerPages, 0) }], false);
write("Broken/empty.cbz", "");
write("Broken/not a zip.cbz", "This is not a comic.\n");
write("Broken/truncated.cbz", sound.subarray(0, sound.length / 2));
write(
  "Broken/no pages.cbz",
  makeZip([{ name: "readme.txt", data: Buffer.from("No pages.\n") }], false),
);
const broken = ["empty", "not a zip", "truncated", "no pages"].map(
  (name) => `Broken/${name}.cbz`,
);

// Files a scan must skip.
write("notes.txt", "Not a comic.\n");
write("Series 01/folder.jpg", pick(innerPages, 1));
write("Series 01/Old Scan.cbr", "Not supported.\n");

writeFileSync(
  join(outDir, "expected.json"),
  JSON.stringify({ comics, broken }, null, 2) + "\n",
);
const bytes = comics.reduce((sum, comic) => sum + comic.bytes, 0);
console.log(
  `${comics.length} comics, ${(bytes / 1e9).toFixed(2)} GB, ` +
    `${comics.filter((comic) => comic.walkthrough).length} with walkthroughs, ` +
    `${broken.length} broken.`,
);
