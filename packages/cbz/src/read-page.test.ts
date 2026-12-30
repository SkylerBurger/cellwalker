import { describe, expect, test, vi } from "vitest";
import { CbzError, DEFAULT_MAX_PAGE_BYTES, openCbz } from "./index.js";
import { mimeTypeFor as mimeOf } from "./pages.js";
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

async function bytesOf(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer());
}

/** Overwrite the uncompressed-size fields (central + local headers). */
async function patchSizes(blob: Blob, size: number): Promise<Blob> {
  const bytes = await bytesOf(blob);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i + 30 < bytes.length; i++) {
    const sig = view.getUint32(i, true);
    if (sig === 0x02014b50) view.setUint32(i + 24, size, true);
    else if (sig === 0x04034b50) view.setUint32(i + 22, size, true);
  }
  return new Blob([bytes]);
}

describe("readPage", () => {
  const page = randomBytes(5000);
  const entries = [
    { path: "001.png", data: page },
    { path: "ComicInfo.xml", data: "<x/>" },
  ];

  test.each([
    ["stored", false],
    ["deflated", true],
  ])("returns the original bytes and type (%s)", async (_n, compress) => {
    const cbz = await openCbz(await makeCbz(entries, { compress }));
    const first = cbz.pages[0]!;
    const byPage = await cbz.readPage(first);
    const byPath = await cbz.readPage("001.png");
    expect(byPage.type).toBe("image/png");
    expect(await bytesOf(byPage)).toEqual(page);
    expect(await bytesOf(byPath)).toEqual(page);
    await cbz.close();
  });

  test("page-not-found for unknown and non-page paths", async () => {
    const cbz = await openCbz(await makeCbz(entries));
    for (const path of ["nope.png", "ComicInfo.xml"]) {
      await expect(cbz.readPage(path)).rejects.toMatchObject({
        code: "page-not-found",
      });
    }
    await cbz.close();
  });

  test("page-too-large from the declared size", async () => {
    const cbz = await openCbz(await makeCbz(entries), { maxPageBytes: 1000 });
    await expect(cbz.readPage("001.png")).rejects.toMatchObject({
      code: "page-too-large",
    });
    await cbz.close();
  });

  test("default limit is 64 MiB", () => {
    expect(DEFAULT_MAX_PAGE_BYTES).toBe(64 * 1024 * 1024);
  });

  test("page-too-large or corrupt-page when the declared size lies", async () => {
    const real = await makeCbz([{ path: "a.png", data: randomBytes(5000) }], {
      compress: false,
    });
    const lying = await patchSizes(real, 100);
    const cbz = await openCbz(lying, { maxPageBytes: 1000 });
    expect(cbz.pages[0]?.uncompressedSize).toBe(100);
    const error = await cbz.readPage("a.png").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CbzError);
    expect(["page-too-large", "corrupt-page"]).toContain(
      (error as CbzError).code,
    );
    await cbz.close();
  });

  test("corrupt-page when stored data fails its CRC", async () => {
    const bytes = await bytesOf(
      await makeCbz([{ path: "a.png", data: randomBytes(2000) }], {
        compress: false,
      }),
    );
    const at = 30 + "a.png".length + 500;
    bytes[at] = (bytes[at] ?? 0) ^ 0xff; // inside the page data
    const cbz = await openCbz(new Blob([bytes]));
    const promise = cbz.readPage("a.png");
    await expect(promise).rejects.toBeInstanceOf(CbzError);
    await expect(promise).rejects.toMatchObject({ code: "corrupt-page" });
    await cbz.close();
  });

  test("a failing read keeps its code when close() happens meanwhile", async () => {
    const bytes = await bytesOf(
      await makeCbz([{ path: "a.png", data: randomBytes(2000) }], {
        compress: false,
      }),
    );
    const at = 30 + "a.png".length + 500;
    bytes[at] = (bytes[at] ?? 0) ^ 0xff;
    const cbz = await openCbz(new Blob([bytes]));
    const promise = cbz.readPage("a.png");
    const closing = cbz.close();
    await expect(promise).rejects.toMatchObject({ code: "corrupt-page" });
    await closing;
  });

  test("closed after close(); close twice is fine", async () => {
    const cbz = await openCbz(await makeCbz(entries));
    await cbz.close();
    await expect(cbz.close()).resolves.toBeUndefined();
    await expect(cbz.readPage("001.png")).rejects.toMatchObject({
      code: "closed",
    });
  });

  test("concurrent reads return the right bytes", async () => {
    const data = [randomBytes(3000), randomBytes(4000), randomBytes(5000)];
    const cbz = await openCbz(
      await makeCbz(data.map((d, i) => ({ path: `${i}.png`, data: d }))),
    );
    const blobs = await Promise.all(cbz.pages.map((p) => cbz.readPage(p)));
    for (const [i, blob] of blobs.entries()) {
      expect(await bytesOf(blob)).toEqual(data[i]);
    }
    await cbz.close();
  });
});

describe("laziness", () => {
  test("reads only the requested page's bytes", async () => {
    const KiB = 1024;
    const data = Array.from({ length: 10 }, () => randomBytes(64 * KiB));
    const archive = await makeCbz(
      data.map((d, i) => ({
        path: `${String(i).padStart(2, "0")}.png`,
        data: d,
      })),
      { compress: false },
    );
    const spy = new SpyBlob([archive]);
    const cbz = await openCbz(spy);
    const afterOpen = spy.sliced;
    // zip.js reads a fixed ~64 KiB tail to find the central directory, so
    // opening costs about one page-sized read regardless of page count.
    expect(afterOpen).toBeLessThan(72 * KiB);

    const blob = await cbz.readPage(cbz.pages[5]!);
    expect(await bytesOf(blob)).toEqual(data[5]);
    const extra = spy.sliced - afterOpen;
    expect(extra).toBeGreaterThanOrEqual(64 * KiB);
    expect(extra).toBeLessThan(64 * KiB + 4 * KiB);
    expect(spy.sliced).toBeLessThan(spy.size / 4);
    await cbz.close();
  });
});

describe("readPage stored fast path", () => {
  const pages = [
    { path: "1.png", data: randomBytes(5000) },
    { path: "2.jpg", data: new Uint8Array([1, 2, 3]) },
    { path: "3.webp", data: randomBytes(70000) },
    { path: "4.gif", data: new Uint8Array(0) },
  ];

  test.each([
    ["stored", false],
    ["deflated", true],
  ])("identical bytes and type on both paths (%s)", async (_n, compress) => {
    const cbz = await openCbz(await makeCbz(pages, { compress }));
    for (const p of pages) {
      const blob = await cbz.readPage(p.path);
      expect(await bytesOf(blob)).toEqual(p.data);
      expect(blob.type).toBe(mimeOf(p.path));
    }
    await cbz.close();
  });

  test("hashPage matches across stored and deflated", async () => {
    const stored = await openCbz(await makeCbz(pages, { compress: false }));
    const deflated = await openCbz(await makeCbz(pages, { compress: true }));
    for (const p of pages) {
      expect(await stored.hashPage(p.path)).toBe(
        await deflated.hashPage(p.path),
      );
    }
    await stored.close();
    await deflated.close();
  });

  test("one direct read, no stream, and an in-memory result", async () => {
    const data = randomBytes(100000);
    const spy = new SpyBlob([
      await makeCbz([{ path: "a.png", data }], { compress: false }),
    ]);
    const cbz = await openCbz(spy);
    const streamedBefore = spy.streamed;
    const readBefore = spy.read;
    const rangesBefore = spy.ranges.length;
    const blob = await cbz.readPage("a.png");
    expect(spy.ranges).toHaveLength(rangesBefore + 1);
    expect(spy.streamed).toBe(streamedBefore);
    expect(spy.read - readBefore).toBeGreaterThanOrEqual(data.length);
    expect(spy.read - readBefore).toBeLessThanOrEqual(data.length + 512);
    // The page no longer depends on the archive.
    const readAfter = spy.read;
    const slicedAfter = spy.sliced;
    expect(await bytesOf(blob)).toEqual(data);
    expect(spy.read).toBe(readAfter);
    expect(spy.sliced).toBe(slicedAfter);
    await cbz.close();
  });

  test.each([
    ["fits the allowance", 100000, 200, 1],
    ["reaches into the data", 100000, 5000, 2],
    ["is longer than the whole first read", 100, 5000, 2],
  ])("an extra field that %s", async (_n, size, extraLength, reads) => {
    const data = randomBytes(size);
    const spy = new SpyBlob([
      await makeCbz(
        [
          { path: "a.png", data, extraLength },
          { path: "b.png", data: randomBytes(100000) },
        ],
        { compress: false },
      ),
    ]);
    const cbz = await openCbz(spy);
    const rangesBefore = spy.ranges.length;
    expect(await bytesOf(await cbz.readPage("a.png"))).toEqual(data);
    expect(spy.ranges).toHaveLength(rangesBefore + reads);
    expect(spy.streamed).toBe(0);
    await cbz.close();
  });

  test("a page with ZIP64 sizes takes one read too", async () => {
    const data = randomBytes(100000);
    const archive = await makeCbz([{ path: "a.png", data, zip64: true }], {
      compress: false,
    });
    const header = new DataView(await archive.slice(0, 30).arrayBuffer());
    expect(header.getUint32(18, true)).toBe(0xffffffff);
    expect(header.getUint32(22, true)).toBe(0xffffffff);
    const spy = new SpyBlob([archive]);
    const cbz = await openCbz(spy);
    const rangesBefore = spy.ranges.length;
    expect(await bytesOf(await cbz.readPage("a.png"))).toEqual(data);
    expect(spy.ranges).toHaveLength(rangesBefore + 1);
    await cbz.close();
  });

  test("a long name does not need a second read", async () => {
    const path = `${"é".repeat(400)}.png`;
    const data = randomBytes(3000);
    const spy = new SpyBlob([
      await makeCbz([{ path, data }], { compress: false }),
    ]);
    const cbz = await openCbz(spy);
    const rangesBefore = spy.ranges.length;
    expect(await bytesOf(await cbz.readPage(path))).toEqual(data);
    expect(spy.ranges).toHaveLength(rangesBefore + 1);
    await cbz.close();
  });

  test("a CRC mismatch is corrupt-page without falling back to streaming", async () => {
    const bytes = await bytesOf(
      await makeCbz([{ path: "a.png", data: randomBytes(2000) }], {
        compress: false,
      }),
    );
    const at = 30 + "a.png".length + 500;
    bytes[at] = (bytes[at] ?? 0) ^ 0xff;
    const spy = new SpyBlob([bytes]);
    const cbz = await openCbz(spy);
    const streamedBefore = spy.streamed;
    await expect(cbz.readPage("a.png")).rejects.toMatchObject({
      code: "corrupt-page",
    });
    expect(spy.streamed).toBe(streamedBefore);
    await cbz.close();
  });

  test("page-too-large applies to stored pages", async () => {
    const cbz = await openCbz(
      await makeCbz([{ path: "a.png", data: randomBytes(5000) }], {
        compress: false,
      }),
      { maxPageBytes: 1000 },
    );
    await expect(cbz.readPage("a.png")).rejects.toMatchObject({
      code: "page-too-large",
    });
    await cbz.close();
  });

  test("a corrupt local header is corrupt-page via the zip.js path", async () => {
    const bytes = await bytesOf(
      await makeCbz([{ path: "a.png", data: randomBytes(2000) }], {
        compress: false,
      }),
    );
    bytes[0] = (bytes[0] ?? 0) ^ 0xff; // local header signature
    const cbz = await openCbz(new Blob([bytes]));
    await expect(cbz.readPage("a.png")).rejects.toMatchObject({
      code: "corrupt-page",
    });
    await cbz.close();
  });

  test("a local header disagreeing with the directory is corrupt-page", async () => {
    const bytes = await bytesOf(
      await makeCbz([{ path: "a.png", data: randomBytes(2000) }], {
        compress: false,
      }),
    );
    // Flip the UTF-8 flag (0x800) in the local header only; it is part of the
    // flags zip.js requires to match the central directory.
    bytes[7] = (bytes[7] ?? 0) ^ 0x08;
    const cbz = await openCbz(new Blob([bytes]));
    await expect(cbz.readPage("a.png")).rejects.toMatchObject({
      code: "corrupt-page",
    });
    await cbz.close();
  });

  test("falls back to streaming when the data cannot be located", async () => {
    const data = randomBytes(5000);
    const spy = new SpyBlob([
      await makeCbz([{ path: "a.png", data }], { compress: false }),
    ]);
    const cbz = await openCbz(spy);
    stub.disableLocate = true;
    try {
      const streamedBefore = spy.streamed;
      expect(await bytesOf(await cbz.readPage("a.png"))).toEqual(data);
      expect(spy.streamed).toBeGreaterThan(streamedBefore);
    } finally {
      stub.disableLocate = false;
    }
    await cbz.close();
  });
});
