import { describe, expect, test } from "vitest";
import {
  BlobReader,
  Uint8ArrayWriter,
  ZipReader,
  type FileEntry,
} from "@zip.js/zip.js";
import type { Walkthrough } from "@cellwalker/format";
import { openCbz } from "./cbz.js";
import type { CbzError } from "./cbz.js";
import { makeCbz } from "./test/make-cbz.js";

const sha = (c: string) => c.repeat(64);

function walkthrough(sha256?: string): Walkthrough {
  return {
    format: "cellwalker-walkthrough",
    version: "0.1",
    pages: [
      { file: "001.jpg", width: 100, height: 200, ...(sha256 && { sha256 }) },
      { file: "002.png", width: 100, height: 200, ...(sha256 && { sha256 }) },
    ],
    views: [{ id: "cover", pages: ["001.jpg"], cells: [] }],
  };
}

const baseEntries = [
  { path: "001.jpg", data: new Uint8Array(2000).fill(7) }, // compressible
  { path: "002.png", data: new Uint8Array([9, 8, 7, 6, 5]), store: true },
  {
    path: "ComicInfo.xml",
    data: "<ComicInfo>" + "x".repeat(500) + "</ComicInfo>",
  },
  { path: "extras/walkthrough.json", data: '{"nested":true}' },
  { path: "extras/" },
];

async function rawEntries(blob: Blob) {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  const entries = await reader.getEntries();
  const out = new Map<
    string,
    {
      meta: unknown;
      raw?: Uint8Array;
      data?: Uint8Array;
    }
  >();
  for (const e of entries) {
    const meta = {
      directory: e.directory,
      compressionMethod: e.compressionMethod,
      compressedSize: e.compressedSize,
      uncompressedSize: e.uncompressedSize,
      crc32: e.signature,
    };
    if (e.directory) {
      out.set(e.filename, { meta });
      continue;
    }
    const f = e as FileEntry;
    const raw = await f.getData(new Uint8ArrayWriter(), {
      passThrough: true,
      useWebWorkers: false,
    });
    const data = await f.getData(new Uint8ArrayWriter(), {
      useWebWorkers: false,
    });
    out.set(e.filename, { meta, raw, data });
  }
  await reader.close();
  return { names: entries.map((e) => e.filename), map: out };
}

async function readBack(blob: Blob) {
  const cbz = await openCbz(blob);
  const result = await cbz.readWalkthrough();
  return { cbz, result };
}

describe("writeWalkthrough", () => {
  test("round trip onto a CBZ with no walkthrough", async () => {
    const source = await openCbz(await makeCbz(baseEntries));
    const out = await source.writeWalkthrough(walkthrough());
    const { cbz, result } = await readBack(out);
    expect(cbz.hasWalkthrough()).toBe(true);
    expect(result?.ok).toBe(true);
    if (result?.ok) {
      const expected = walkthrough();
      for (const page of expected.pages) {
        page.sha256 = await source.hashPage(page.file);
      }
      expect(result.walkthrough).toEqual(expected);
    }
    expect(cbz.pages.map((p) => p.path)).toEqual(
      source.pages.map((p) => p.path),
    );
    await source.close();
    await cbz.close();
  });

  test("copies every original entry byte for byte", async () => {
    const srcBlob = await makeCbz(baseEntries);
    const cbz = await openCbz(srcBlob);
    const out = await cbz.writeWalkthrough(walkthrough());
    const before = await rawEntries(srcBlob);
    const after = await rawEntries(out);
    for (const name of before.names) {
      expect(after.map.get(name), name).toEqual(before.map.get(name));
    }
    // Both compression methods are covered.
    const methods = new Set(
      [...before.map.values()].map(
        (v) => (v.meta as { compressionMethod: number }).compressionMethod,
      ),
    );
    expect(methods.size).toBeGreaterThan(1);
    await cbz.close();
  });

  test("replaces an existing root walkthrough.json", async () => {
    const cbz = await openCbz(
      await makeCbz([
        ...baseEntries,
        { path: "walkthrough.json", data: '{"old":true}' },
      ]),
    );
    const out = await cbz.writeWalkthrough(walkthrough());
    const { names } = await rawEntries(out);
    expect(names.filter((n) => n === "walkthrough.json")).toHaveLength(1);
    expect(names).toContain("extras/walkthrough.json");
    const { cbz: back, result } = await readBack(out);
    expect(result?.ok).toBe(true);
    await back.close();
    await cbz.close();
  });

  test("replaces every root case-variant with one lowercase entry", async () => {
    const cbz = await openCbz(
      await makeCbz([
        ...baseEntries,
        { path: "Walkthrough.JSON", data: '{"old":1}' },
        { path: "WALKTHROUGH.json", data: '{"old":2}' },
      ]),
    );
    const out = await cbz.writeWalkthrough(walkthrough());
    const { names } = await rawEntries(out);
    expect(names.filter((n) => n.toLowerCase() === "walkthrough.json")).toEqual(
      ["walkthrough.json"],
    );
    expect(names).toContain("extras/walkthrough.json");
    const { cbz: back, result } = await readBack(out);
    expect(result?.ok).toBe(true);
    await back.close();
    await cbz.close();
  });

  test("preserves the archive comment", async () => {
    const cbz = await openCbz(
      await makeCbz(baseEntries, { comment: "hello comment" }),
    );
    const out = await cbz.writeWalkthrough(walkthrough());
    const reader = new ZipReader(new BlobReader(out), {
      useWebWorkers: false,
    });
    await reader.getEntries();
    expect(new TextDecoder().decode(reader.comment)).toBe("hello comment");
    await reader.close();
    await cbz.close();
  });

  describe("fingerprints", () => {
    test("overwrites stale values without mutating the input", async () => {
      const cbz = await openCbz(await makeCbz(baseEntries));
      const input = walkthrough(sha("a"));
      const snapshot = structuredClone(input);
      const out = await cbz.writeWalkthrough(input);
      expect(input).toEqual(snapshot);
      const { cbz: back, result } = await readBack(out);
      expect(result?.ok).toBe(true);
      if (result?.ok) {
        for (const page of result.walkthrough.pages) {
          expect(page.sha256).toBe(await cbz.hashPage(page.file));
          expect(page.sha256).not.toBe(sha("a"));
        }
      }
      await back.close();
      await cbz.close();
    });

    test("fingerprints: false writes sha256 as given", async () => {
      const cbz = await openCbz(await makeCbz(baseEntries));
      for (const input of [walkthrough(), walkthrough(sha("b"))]) {
        const out = await cbz.writeWalkthrough(input, { fingerprints: false });
        const { cbz: back, result } = await readBack(out);
        expect(result?.ok).toBe(true);
        if (result?.ok) {
          expect(result.walkthrough.pages.map((p) => p.sha256)).toEqual(
            input.pages.map((p) => p.sha256),
          );
        }
        await back.close();
      }
      await cbz.close();
    });

    test("a missing referenced page rejects page-not-found", async () => {
      const cbz = await openCbz(await makeCbz([baseEntries[0]!]));
      await expect(cbz.writeWalkthrough(walkthrough())).rejects.toMatchObject({
        name: "CbzError",
        code: "page-not-found",
      } satisfies Partial<CbzError>);
      // Without fingerprints the page need not exist.
      await expect(
        cbz.writeWalkthrough(walkthrough(), { fingerprints: false }),
      ).resolves.toBeInstanceOf(Blob);
      await cbz.close();
    });
  });

  test("rejects closed after close()", async () => {
    const cbz = await openCbz(await makeCbz(baseEntries));
    await cbz.close();
    await expect(cbz.writeWalkthrough(walkthrough())).rejects.toMatchObject({
      code: "closed",
    });
  });

  test("writing twice keeps one walkthrough and identical pages", async () => {
    const srcBlob = await makeCbz(baseEntries, { comment: "c" });
    const first = await openCbz(srcBlob);
    const out1 = await first.writeWalkthrough(walkthrough());
    const second = await openCbz(out1);
    const out2 = await second.writeWalkthrough(walkthrough());
    const before = await rawEntries(srcBlob);
    const after = await rawEntries(out2);
    expect(after.names.filter((n) => n === "walkthrough.json")).toHaveLength(1);
    for (const name of before.names) {
      expect(after.map.get(name), name).toEqual(before.map.get(name));
    }
    await first.close();
    await second.close();
  });
});
