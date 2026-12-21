import { describe, expect, test, vi } from "vitest";
import { CbzError, openCbz } from "./index.js";
import { gif, jpeg, png, webpLossy } from "./test/image-bytes.js";
import { makeCbz } from "./test/make-cbz.js";
import { randomBytes, SpyBlob } from "./test/spy-blob.js";

const stub = vi.hoisted(() => ({ disableLocate: false }));
vi.mock("./stored.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./stored.js")>();
  return {
    ...actual,
    locateStoredData: (...args: Parameters<typeof actual.locateStoredData>) =>
      stub.disableLocate
        ? Promise.resolve(undefined)
        : actual.locateStoredData(...args),
  };
});

const MiB = 1024 * 1024;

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
  { path: "5.png", data: png(5, 5).subarray(0, 14) },
  { path: "6.gif", data: withPadding(gif(321, 123), 5000) },
];

function bigPage(header: Uint8Array, size: number): Uint8Array {
  const page = new Uint8Array(header.length + size);
  page.set(header);
  page.set(randomBytes(size), header.length);
  return page;
}

describe("readPageSize", () => {
  test.each([
    ["stored", false],
    ["deflated", true],
  ])("returns sizes (%s)", async (_n, compress) => {
    const cbz = await openCbz(await makeCbz(entries, { compress }));
    const sizes = await Promise.all(cbz.pages.map((p) => cbz.readPageSize(p)));
    expect(sizes).toEqual([
      { width: 640, height: 480 },
      { width: 1500, height: 1000 },
      { width: 800, height: 1200 },
      undefined, // unknown format
      undefined, // truncated header
      { width: 321, height: 123 },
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
    const cbz = await openCbz(await makeCbz(entries));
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

  test("stops reading early (stored: fast path)", async () => {
    const page = bigPage(png(300, 200), 2 * MiB);
    const archive = await makeCbz([{ path: "big.png", data: page }], {
      compress: false,
    });
    const spy = new SpyBlob([archive]);
    const cbz = await openCbz(spy);
    const readAfterOpen = spy.read;
    const streamedAfterOpen = spy.streamed;

    expect(await cbz.readPageSize("big.png")).toEqual({
      width: 300,
      height: 200,
    });
    const read = spy.read - readAfterOpen;
    expect(read).toBeGreaterThan(0);
    expect(read).toBeLessThanOrEqual(4096 + 512);
    expect(spy.streamed).toBe(streamedAfterOpen);
    await cbz.close();
  });

  test("stops reading early (deflated: streaming)", async () => {
    const page = bigPage(png(300, 200), 2 * MiB);
    const archive = await makeCbz([{ path: "big.png", data: page }]);
    const spy = new SpyBlob([archive]);
    const cbz = await openCbz(spy);
    const afterOpen = spy.streamed;

    expect(await cbz.readPageSize("big.png")).toEqual({
      width: 300,
      height: 200,
    });
    const extra = spy.streamed - afterOpen;
    // zip.js hands our writable 256 KiB chunks and buffers a few more 64 KiB
    // pulls ahead before the abort lands; with incompressible data the
    // inflater also reads ahead (observed: 1.7 MiB of 2 MiB).
    expect(extra).toBeGreaterThan(0); // the stream path really ran
    expect(extra).toBeLessThan(page.length);
    await cbz.close();
  });

  test.each([
    ["png", png(300, 200), { width: 300, height: 200 }],
    ["gif", gif(321, 123), { width: 321, height: 123 }],
    ["webp", webpLossy(800, 1200), { width: 800, height: 1200 }],
  ])("stored %s reads about one header", async (name, header, expected) => {
    const archive = await makeCbz(
      [{ path: `p.${name}`, data: bigPage(header, 300 * 1024) }],
      { compress: false },
    );
    const spy = new SpyBlob([archive]);
    const cbz = await openCbz(spy);
    const afterOpen = spy.read;
    expect(await cbz.readPageSize(`p.${name}`)).toEqual(expected);
    expect(spy.read - afterOpen).toBeLessThanOrEqual(4096 + 512);
    await cbz.close();
  });

  test("stored JPEG with a 60 KiB APP1 before the SOF", async () => {
    const base = jpeg(300, 200);
    const app = [
      0xff,
      0xe1,
      0xea,
      0x60,
      ...new Array<number>(0xea60 - 2).fill(0),
    ];
    const page = new Uint8Array(base.length + app.length + 2 * MiB);
    page.set(base.subarray(0, 2));
    page.set(app, 2);
    page.set(base.subarray(2), 2 + app.length);
    page.set(randomBytes(2 * MiB), base.length + app.length);
    const archive = await makeCbz([{ path: "x.jpg", data: page }], {
      compress: false,
    });
    const spy = new SpyBlob([archive]);
    const cbz = await openCbz(spy);
    const afterOpen = spy.read;
    expect(await cbz.readPageSize("x.jpg")).toEqual({
      width: 300,
      height: 200,
    });
    const read = spy.read - afterOpen;
    expect(read).toBeLessThan(300 * 1024);
    expect(read).toBeLessThan(page.length / 4);
    await cbz.close();
  });

  test.each([
    ["stored", false],
    ["deflated", true],
  ])(
    "gives up when the JPEG header is past 1 MiB (%s)",
    async (_n, compress) => {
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
        compress,
      });
      const spy = new SpyBlob([archive]);
      const cbz = await openCbz(spy);
      const readAfterOpen = spy.read;
      const streamedAfterOpen = spy.streamed;
      expect(await cbz.readPageSize("big.jpg")).toBeUndefined();
      if (compress) {
        const extra = spy.streamed - streamedAfterOpen;
        expect(extra).toBeGreaterThan(0);
        expect(extra).toBeLessThan(page.length / 2);
      } else {
        const read = spy.read - readAfterOpen;
        expect(read).toBeLessThanOrEqual(MiB + 8 * 1024);
        expect(spy.streamed).toBe(streamedAfterOpen);
      }
      await cbz.close();
    },
  );

  test("stored page over maxPageBytes with a real PNG header gives undefined", async () => {
    const cbz = await openCbz(
      await makeCbz([{ path: "a.png", data: withPadding(png(10, 10), 5000) }], {
        compress: false,
      }),
      { maxPageBytes: 1000 },
    );
    expect(await cbz.readPageSize("a.png")).toBeUndefined();
    await cbz.close();
  });

  test("a local header disagreeing with the directory is corrupt-page", async () => {
    const bytes = new Uint8Array(
      await (
        await makeCbz([{ path: "a.png", data: randomBytes(2000) }], {
          compress: false,
        })
      ).arrayBuffer(),
    );
    // Flip the UTF-8 flag (0x800) in the local header only; it is part of the
    // flags zip.js requires to match the central directory.
    bytes[7] = (bytes[7] ?? 0) ^ 0x08;
    const cbz = await openCbz(new Blob([bytes]));
    await expect(cbz.readPageSize("a.png")).rejects.toMatchObject({
      code: "corrupt-page",
    });
    await cbz.close();
  });

  test("falls back to streaming when the local header is corrupt", async () => {
    const bytes = new Uint8Array(
      await (
        await makeCbz(
          [{ path: "a.png", data: withPadding(png(10, 20), 5000) }],
          {
            compress: false,
          },
        )
      ).arrayBuffer(),
    );
    expect([...bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
    bytes[2] = 0xee; // break the local signature; central directory intact
    const spy = new SpyBlob([bytes]);
    const cbz = await openCbz(spy);
    // The fast path gives up; zip.js then rejects the bad local header, and
    // that surfaces as the usual CbzError, never a raw Error.
    const error = await cbz.readPageSize("a.png").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CbzError);
    expect((error as CbzError).code).toBe("corrupt-page");
    await cbz.close();
  });

  test("falls back to streaming when locateStoredData gives up", async () => {
    const archive = await makeCbz(
      [{ path: "a.png", data: withPadding(png(10, 20), 5000) }],
      { compress: false },
    );
    const spy = new SpyBlob([archive]);
    const cbz = await openCbz(spy);
    const afterOpen = spy.streamed;
    stub.disableLocate = true;
    try {
      expect(await cbz.readPageSize("a.png")).toEqual({
        width: 10,
        height: 20,
      });
    } finally {
      stub.disableLocate = false;
    }
    expect(spy.streamed).toBeGreaterThan(afterOpen);
    await cbz.close();
  });
});
