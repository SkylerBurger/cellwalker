import { describe, expect, test } from "vitest";
import { CbzError, DEFAULT_MAX_PAGE_BYTES, openCbz } from "./index.js";
import { makeCbz } from "./test/make-cbz.js";

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(length));
  for (let offset = 0; offset < length; offset += 65536) {
    crypto.getRandomValues(out.subarray(offset, offset + 65536));
  }
  return out;
}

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

class SpyBlob extends Blob {
  readonly ranges: [number, number][] = [];
  constructor(parts: BlobPart[]) {
    super(parts);
  }
  get sliced(): number {
    return this.ranges.reduce((sum, [a, b]) => sum + (b - a), 0);
  }
  override slice(start?: number, end?: number, type?: string): Blob {
    const s = start ?? 0;
    const e = Math.min(end ?? this.size, this.size);
    this.ranges.push([s, e]);
    return super.slice(start, end, type);
  }
}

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
