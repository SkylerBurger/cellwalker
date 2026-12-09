import { describe, expect, test } from "vitest";
import { openCbz } from "./index.js";
import { jpeg, png, webpLossy } from "./test/image-bytes.js";
import { makeCbz } from "./test/make-cbz.js";
import { randomBytes, SpyBlob } from "./test/spy-blob.js";

function withPadding(header: Uint8Array, padding: number): Uint8Array {
  const out = new Uint8Array(header.length + padding);
  out.set(header);
  return out;
}

const entries = [
  { path: "1.png", data: withPadding(png(640, 480), 20000) },
  {
    path: "2.jpg",
    data: withPadding(jpeg(1000, 1500, { orientation: 6 }), 20000),
  },
  { path: "3.webp", data: withPadding(webpLossy(800, 1200), 20000) },
  { path: "4.gif", data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) },
];

describe("readPageSize", () => {
  test.each([
    ["stored", false],
    ["deflated", true],
  ])("returns sizes (%s)", async (_n, compress) => {
    const cbz = await openCbz(await makeCbz(entries, { compress }));
    const sizes = await Promise.all(
      cbz.pages.slice(0, 3).map((p) => cbz.readPageSize(p)),
    );
    expect(sizes).toEqual([
      { width: 640, height: 480 },
      { width: 1500, height: 1000 },
      { width: 800, height: 1200 },
    ]);
    await cbz.close();
  });

  test("accepts a path string", async () => {
    const cbz = await openCbz(await makeCbz(entries));
    expect(await cbz.readPageSize("1.png")).toEqual({
      width: 640,
      height: 480,
    });
    await cbz.close();
  });

  test("unknown format and truncated entries give undefined", async () => {
    const cbz = await openCbz(
      await makeCbz([
        ...entries,
        { path: "5.png", data: png(5, 5).subarray(0, 14) },
      ]),
    );
    expect(await cbz.readPageSize("4.gif")).toBeUndefined();
    expect(await cbz.readPageSize("5.png")).toBeUndefined();
    await cbz.close();
  });

  test("returns undefined when the page exceeds maxPageBytes", async () => {
    const cbz = await openCbz(
      await makeCbz([{ path: "a.png", data: new Uint8Array(5000) }]),
      { maxPageBytes: 1000 },
    );
    expect(await cbz.readPageSize("a.png")).toBeUndefined();
    await cbz.close();
  });

  test("page-not-found", async () => {
    const cbz = await openCbz(await makeCbz(entries));
    await expect(cbz.readPageSize("nope.png")).rejects.toMatchObject({
      code: "page-not-found",
    });
    await cbz.close();
  });

  test("closed", async () => {
    const cbz = await openCbz(await makeCbz(entries));
    await cbz.close();
    await expect(cbz.readPageSize("1.png")).rejects.toMatchObject({
      code: "closed",
    });
  });

  test("stops reading early", async () => {
    const MiB = 1024 * 1024;
    const page = new Uint8Array(png(300, 200).length + 2 * MiB);
    page.set(png(300, 200));
    page.set(randomBytes(2 * MiB), png(300, 200).length);
    const archive = await makeCbz([{ path: "big.png", data: page }], {
      compress: false,
    });
    const spy = new SpyBlob([archive]);
    const cbz = await openCbz(spy);
    const afterOpen = spy.streamed;

    expect(await cbz.readPageSize("big.png")).toEqual({
      width: 300,
      height: 200,
    });
    const extra = spy.streamed - afterOpen;
    // zip.js slices the entry's whole range up front (so `spy.sliced` is the
    // full page) but consumes it lazily as a stream. Its pipeline hands our
    // writable 256 KiB chunks (the header is in the first) and buffers a few
    // more 64 KiB pulls ahead (observed: 832 KiB) before the abort lands.
    // Allow up to 1 MiB, half of the 2 MiB page.
    expect(extra).toBeGreaterThan(0); // the stream path really ran
    expect(extra).toBeLessThanOrEqual(1024 * 1024);
    expect(extra).toBeLessThan(page.length);
    await cbz.close();
  });

  test("gives up when the JPEG header is past 1 MiB", async () => {
    const MiB = 1024 * 1024;
    const base = jpeg(300, 200);
    const app: number[] = [];
    for (let i = 0; i < 18; i++) {
      app.push(0xff, 0xe1, 0xff, 0xff, ...new Array<number>(65533).fill(0));
    }
    const prefix = new Uint8Array([...base.subarray(0, 2), ...app]);
    const page = new Uint8Array(prefix.length + base.length + 3 * MiB);
    page.set(prefix);
    page.set(base.subarray(2), prefix.length);
    page.set(randomBytes(3 * MiB), prefix.length + base.length - 2);
    expect(prefix.length).toBeGreaterThan(MiB);
    const archive = await makeCbz([{ path: "big.jpg", data: page }], {
      compress: false,
    });
    const spy = new SpyBlob([archive]);
    const cbz = await openCbz(spy);
    const afterOpen = spy.streamed;
    expect(await cbz.readPageSize("big.jpg")).toBeUndefined();
    const extra = spy.streamed - afterOpen;
    expect(extra).toBeGreaterThan(0);
    expect(extra).toBeLessThan(page.length / 2);
    await cbz.close();
  });
});
