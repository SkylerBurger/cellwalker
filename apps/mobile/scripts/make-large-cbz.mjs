// Writes a large CBZ for device measurements. Needs ffmpeg on the PATH.
//
//   node apps/mobile/scripts/make-large-cbz.mjs <out.cbz> <pages> [WxH]
//
// The pages are a few noisy JPEGs repeated, stored uncompressed as most real
// CBZs are, so files of different lengths have pages of the same size and
// decode cost. Plain ZIP only: stay under 4 GiB and 65,535 pages.
import { execFileSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { once } from "node:events";
import { Buffer } from "node:buffer";
import process from "node:process";
import { crc32 } from "node:zlib";

const DISTINCT_PAGES = 8;
const DOS_DATE = 0x21; // 1980-01-01

const [out, count, size = "1988x3056"] = process.argv.slice(2);
const pages = Number(count);
if (!out || !Number.isInteger(pages) || pages < 1 || pages > 65_535) {
  throw new Error("usage: make-large-cbz.mjs <out.cbz> <pages> [WxH]");
}

function makePage(index) {
  return execFileSync(
    "ffmpeg",
    [
      ["-v", "error", "-f", "lavfi", "-i", `testsrc2=size=${size}:rate=1`],
      ["-vf", `trim=start_frame=${index},noise=alls=36:all_seed=${index + 1}`],
      ["-frames:v", "1", "-q:v", "5", "-f", "mjpeg", "-"],
    ].flat(),
    { maxBuffer: 512 * 1024 * 1024 },
  );
}

const images = Array.from(
  { length: Math.min(DISTINCT_PAGES, pages) },
  (_, i) => {
    const data = makePage(i);
    return { data, crc: crc32(data) };
  },
);

/** The header fields the local and central records share. */
function common({ data, crc }, nameLength) {
  const b = Buffer.alloc(26);
  b.writeUInt16LE(20, 0); // version needed
  b.writeUInt16LE(DOS_DATE, 8);
  b.writeUInt32LE(crc, 10);
  b.writeUInt32LE(data.length, 14);
  b.writeUInt32LE(data.length, 18);
  b.writeUInt16LE(nameLength, 22);
  return b;
}

const file = createWriteStream(out);
let offset = 0;
async function write(...chunks) {
  for (const chunk of chunks) {
    offset += chunk.length;
    if (offset > 0xffffffff) throw new Error("over 4 GiB: needs ZIP64");
    if (!file.write(chunk)) await once(file, "drain");
  }
}

const central = [];
for (let i = 0; i < pages; i++) {
  const image = images[i % images.length];
  const name = Buffer.from(`page-${String(i + 1).padStart(5, "0")}.jpg`);
  const shared = common(image, name.length);
  const record = Buffer.alloc(46);
  record.writeUInt32LE(0x02014b50, 0);
  record.writeUInt16LE(20, 4); // version made by
  shared.copy(record, 6);
  record.writeUInt32LE(offset, 42);
  central.push(record, name);
  await write(Buffer.from("PK\x03\x04", "latin1"), shared, name, image.data);
}

const start = offset;
await write(...central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(pages, 8);
end.writeUInt16LE(pages, 10);
end.writeUInt32LE(offset - start, 12);
end.writeUInt32LE(start, 16);
await write(end);
file.end();
await once(file, "finish");
process.stdout.write(`${out}: ${pages} pages, ${offset} bytes\n`);
