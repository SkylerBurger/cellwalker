import { BlobReader, ZipReader } from "@zip.js/zip.js";
import { describe, expect, test } from "vitest";
import { CbzError, openCbz } from "./index.js";
import { makeCbz } from "./test/make-cbz.js";

// Deterministic page; digest computed independently with node:crypto.
const page = Uint8Array.from(
  { length: 5000 },
  (_, i) => (i * 7 + (i >> 8)) % 251,
);
const expected =
  "dbde393c964763176ecf2f9399a686d528e99d1d4e8675047df969c1255e2592";

async function methodOf(blob: Blob, path: string): Promise<number | undefined> {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  const entry = (await reader.getEntries()).find((e) => e.filename === path);
  await reader.close();
  return entry?.compressionMethod;
}

describe("hashPage", () => {
  test.each([
    ["stored", false, 0],
    ["deflated", true, 8],
  ])("hashes the uncompressed bytes (%s)", async (_name, compress, method) => {
    const blob = await makeCbz([{ path: "001.png", data: page }], {
      compress,
    });
    expect(await methodOf(blob, "001.png")).toBe(method);
    const cbz = await openCbz(blob);
    const hash = await cbz.hashPage(cbz.pages[0]!);
    expect(hash).toBe(expected);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await cbz.hashPage("001.png")).toBe(expected);
    await cbz.close();
  });

  test("rejects page-not-found for a missing page", async () => {
    const cbz = await openCbz(await makeCbz([{ path: "001.png" }]));
    await expect(cbz.hashPage("nope.png")).rejects.toMatchObject({
      code: "page-not-found",
    });
    await cbz.close();
  });

  test("rejects closed after close()", async () => {
    const cbz = await openCbz(await makeCbz([{ path: "001.png" }]));
    const first = cbz.pages[0]!;
    await cbz.close();
    const error = await cbz.hashPage(first).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CbzError);
    expect(error).toMatchObject({ code: "closed" });
  });

  test("rejects page-too-large like readPage", async () => {
    const cbz = await openCbz(
      await makeCbz([{ path: "001.png", data: page }]),
      { maxPageBytes: 100 },
    );
    await expect(cbz.hashPage("001.png")).rejects.toMatchObject({
      code: "page-too-large",
    });
    await cbz.close();
  });
});
