import { FORMAT_ID, FORMAT_VERSION } from "@panelwalker/format";
import { describe, expect, test } from "vitest";
import { CbzError, openCbz, openWritableCbz } from "./index.js";
import { makeCbz } from "./test/make-cbz.js";
import type { MakeCbzEntry } from "./test/make-cbz.js";

const pages: MakeCbzEntry[] = [
  { path: "1.png", data: "aaa" },
  { path: "2.png", data: "bbb" },
];

async function fp(entries: MakeCbzEntry[], blob?: Blob) {
  const cbz = await openCbz(blob ?? (await makeCbz(entries)));
  try {
    return await cbz.fingerprint();
  } finally {
    await cbz.close();
  }
}

describe("fingerprint", () => {
  test("is a SHA-256 hex string, stable for the same book", async () => {
    const a = await fp(pages);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await fp(pages)).toBe(a);
  });

  test("is the same after writeWalkthrough", async () => {
    const cbz = await openWritableCbz(await makeCbz(pages));
    const before = await cbz.fingerprint();
    const written = await cbz.writeWalkthrough({
      format: FORMAT_ID,
      version: FORMAT_VERSION,
      pages: [{ file: "1.png", width: 10, height: 10 }],
      views: [{ id: "v", pages: ["1.png"], cells: [] }],
    });
    await cbz.close();
    expect(await fp([], written)).toBe(before);
  });

  test("changes when page bytes or names change", async () => {
    const base = await fp(pages);
    expect(await fp([pages[0]!, { path: "2.png", data: "bbc" }])).not.toBe(
      base,
    );
    expect(await fp([pages[0]!, { path: "3.png", data: "bbb" }])).not.toBe(
      base,
    );
    expect(await fp([pages[0]!])).not.toBe(base);
  });

  test("does not depend on entry order", async () => {
    expect(await fp([...pages].reverse())).toBe(await fp(pages));
  });

  test("ignores walkthrough.json and non-page files", async () => {
    const base = await fp(pages);
    expect(await fp([...pages, { path: "walkthrough.json", data: "{}" }])).toBe(
      base,
    );
    expect(
      await fp([...pages, { path: "walkthrough.json", data: '{"a":1}' }]),
    ).toBe(base);
    expect(await fp([...pages, { path: "ComicInfo.xml", data: "<x/>" }])).toBe(
      base,
    );
  });

  test("rejects closed", async () => {
    const cbz = await openCbz(await makeCbz(pages));
    await cbz.close();
    await expect(cbz.fingerprint()).rejects.toMatchObject({
      code: "closed",
    });
    await expect(cbz.fingerprint()).rejects.toBeInstanceOf(CbzError);
  });
});
