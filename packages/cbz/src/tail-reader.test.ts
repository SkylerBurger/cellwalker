import { describe, expect, test } from "vitest";
import { openCbz } from "./index.js";
import { TailReader } from "./tail-reader.js";
import { makeCbz } from "./test/make-cbz.js";
import { randomBytes, SpyBlob } from "./test/spy-blob.js";

/** What zip.js reads from the end of the file to find the directory. */
const TAIL_BYTES = 22 + 0xffff;

describe("reads to open a comic", () => {
  test.each([
    ["stored", false],
    ["compressed", true],
  ])("one when the directory is in the tail (%s)", async (_name, compress) => {
    const entries = Array.from({ length: 30 }, (_, i) => ({
      path: `page${String(i).padStart(2, "0")}.jpg`,
      data: randomBytes(16 * 1024),
    }));
    const spy = new SpyBlob([await makeCbz(entries, { compress })]);
    expect(spy.size).toBeGreaterThan(TAIL_BYTES);
    const cbz = await openCbz(spy);
    expect(spy.ranges).toEqual([[spy.size - TAIL_BYTES, spy.size]]);
    expect(cbz.pages.map((page) => page.path)).toEqual(
      entries.map((entry) => entry.path),
    );
    await cbz.close();
  });

  test("the directory is read again when it does not fit in the tail", async () => {
    const name = "x".repeat(200);
    const entries = Array.from({ length: 400 }, (_, i) => ({
      path: `${name}${String(i).padStart(3, "0")}.jpg`,
      data: "page",
    }));
    const spy = new SpyBlob([await makeCbz(entries, { compress: false })]);
    const cbz = await openCbz(spy);
    expect(cbz.pages).toHaveLength(400);
    const directoryReads = spy.ranges.filter(
      ([start, end]) => start < spy.size - TAIL_BYTES && end - start > 1024,
    );
    expect(directoryReads).toHaveLength(1);
    await cbz.close();
  });
});

describe("TailReader", () => {
  const data = randomBytes(1000);

  function setup() {
    const spy = new SpyBlob([data]);
    return { spy, reader: new TailReader(spy) };
  }

  test("answers from the tail, up to both of its ends", async () => {
    const { spy, reader } = setup();
    expect(await reader.readUint8Array(600, 400)).toEqual(data.slice(600));
    expect(await reader.readUint8Array(600, 10)).toEqual(data.slice(600, 610));
    expect(await reader.readUint8Array(990, 10)).toEqual(data.slice(990));
    expect(spy.ranges).toEqual([[600, 1000]]);
  });

  test("reads what is not wholly in the tail", async () => {
    const { spy, reader } = setup();
    await reader.readUint8Array(600, 400);
    expect(await reader.readUint8Array(599, 10)).toEqual(data.slice(599, 609));
    expect(spy.ranges).toEqual([
      [600, 1000],
      [599, 609],
    ]);
  });

  test("changing a result does not change the next one", async () => {
    const { reader } = setup();
    await reader.readUint8Array(600, 400);
    (await reader.readUint8Array(700, 10)).fill(0);
    expect(await reader.readUint8Array(700, 10)).toEqual(data.slice(700, 710));
  });

  test("keeps nothing after release", async () => {
    const { spy, reader } = setup();
    await reader.readUint8Array(600, 400);
    reader.release();
    await reader.readUint8Array(600, 400);
    await reader.readUint8Array(700, 10);
    expect(spy.ranges).toHaveLength(3);
  });
});
