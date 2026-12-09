import { describe, expect, test } from "vitest";
import { openCbz } from "./index.js";
import { makeCbz } from "./test/make-cbz.js";
import type { MakeCbzEntry } from "./test/make-cbz.js";
import { randomBytes, SpyBlob } from "./test/spy-blob.js";

const PAGE_BYTES = 32 * 1024;
const CHAPTERS = 4;
const PAGES_PER_CHAPTER = 80;
const SLACK = 4 * 1024;
// zip.js reads a fixed 64 KiB from the end of the file to find the
// end-of-central-directory record.
const TAIL_READ = 64 * 1024;

/** Size of the central directory, from the EOCD record (size field at offset 12). */
async function centralDirectorySize(blob: Blob): Promise<number> {
  const tail = new Uint8Array(await blob.slice(blob.size - 22).arrayBuffer());
  const view = new DataView(tail.buffer);
  expect(view.getUint32(0, true)).toBe(0x06054b50); // no archive comment
  return view.getUint32(12, true);
}

describe("large stored CBZ", () => {
  const chapterNames = Array.from(
    { length: CHAPTERS },
    (_, c) => `Ch${String(c + 1).padStart(2, "0")}`,
  );
  const pagePayloads = new Map<string, Uint8Array<ArrayBuffer>>();
  const entries: MakeCbzEntry[] = [
    { path: "ComicInfo.xml", data: "<ComicInfo/>" },
    { path: "__MACOSX/Ch01/._page1.jpg", data: "junk" },
  ];
  for (const chapter of chapterNames) {
    for (let p = 1; p <= PAGES_PER_CHAPTER; p++) {
      const path = `${chapter}/page${p}.jpg`;
      const data = randomBytes(PAGE_BYTES);
      pagePayloads.set(path, data);
      entries.push({ path, data });
    }
  }
  entries.push({ path: "Thumbs.db", data: "junk" });

  test("opens and reads pages lazily", async () => {
    const archive = await makeCbz(entries, { compress: false });
    const spy = new SpyBlob([archive]);
    const cdSize = await centralDirectorySize(spy);
    spy.ranges.length = 0;

    const cbz = await openCbz(spy);
    const total = CHAPTERS * PAGES_PER_CHAPTER;
    expect(cbz.pages).toHaveLength(total);
    expect(cbz.pages[0]?.path).toBe("Ch01/page1.jpg");
    expect(cbz.pages.at(-1)?.path).toBe("Ch04/page80.jpg");
    const paths = cbz.pages.map((p) => p.path);
    expect(paths.indexOf("Ch01/page9.jpg")).toBeLessThan(
      paths.indexOf("Ch01/page10.jpg"),
    );
    expect(paths.indexOf("Ch01/page10.jpg")).toBe(9);
    expect(paths.indexOf("Ch01/page80.jpg") + 1).toBe(
      paths.indexOf("Ch02/page1.jpg"),
    );
    cbz.pages.forEach((p, i) => expect(p.index).toBe(i));

    // Open reads the fixed tail plus the central directory (which may extend
    // past the tail), never page data.
    const openBytes = spy.sliced;
    expect(openBytes).toBeLessThanOrEqual(TAIL_READ + cdSize + SLACK);

    // `sliced` (bytes requested from the Blob) is the counter that reflects
    // zip.js reads here: it pulls data with slice().arrayBuffer(), so the
    // spy's `streamed` counter stays at zero.
    const readCost = () => spy.sliced;
    const before = readCost();
    const blob = await cbz.readPage(cbz.pages[200]!);
    const firstRead = readCost() - before;
    expect(firstRead).toBeLessThanOrEqual(PAGE_BYTES + SLACK);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(
      pagePayloads.get(cbz.pages[200]!.path),
    );
    expect(spy.sliced).toBeLessThan(archive.size * 0.05);

    const sequential: number[] = [];
    for (const index of [3, 90, 150, 250, 319]) {
      const start = readCost();
      const page = cbz.pages[index]!;
      const data = await cbz.readPage(page);
      sequential.push(readCost() - start);
      expect(sequential.at(-1)).toBeLessThanOrEqual(PAGE_BYTES + SLACK);
      expect(data.size).toBe(PAGE_BYTES);
    }
    await cbz.close();
  });
});
