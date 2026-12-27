import { describe, expect, test } from "vitest";
import { blankPageImage, insertedPageName } from "./blank-page.js";
import { crc32 } from "./crc32.js";
import { parseImageSize } from "./image-size.js";
import { planPageRenames } from "./page-renames.js";
import { comparePagePaths } from "./pages.js";

/** The chunks of a PNG by type, with every CRC checked. */
async function chunksOf(png: Blob) {
  const bytes = new Uint8Array(await png.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const chunks = new Map<string, Uint8Array<ArrayBuffer>>();
  let at = 8;
  while (at < bytes.length) {
    const length = view.getUint32(at);
    const body = bytes.slice(at + 4, at + 8 + length);
    expect(view.getUint32(at + 8 + length)).toBe(crc32(body));
    chunks.set(new TextDecoder().decode(body.subarray(0, 4)), body.slice(4));
    at += 12 + length;
  }
  return chunks;
}

describe("blankPageImage", () => {
  test.each([
    ["white", 0xff],
    ["black", 0x00],
  ] as const)(
    "is a plain %s PNG of the size asked for",
    async (color, fill) => {
      const png = await blankPageImage({ width: 17, height: 3 }, color);
      expect(png.type).toBe("image/png");
      expect(parseImageSize(new Uint8Array(await png.arrayBuffer()))).toEqual({
        width: 17,
        height: 3,
      });
      const chunks = await chunksOf(png);
      expect([...chunks.keys()]).toEqual(["IHDR", "IDAT", "IEND"]);
      // 1 bit per pixel, grayscale, no interlace.
      expect([...chunks.get("IHDR")!.subarray(8)]).toEqual([1, 0, 0, 0, 0]);
      const rows = await new Response(
        new Blob([chunks.get("IDAT")!])
          .stream()
          .pipeThrough(new DecompressionStream("deflate")),
      ).arrayBuffer();
      const row = [0, fill, fill, fill];
      expect([...new Uint8Array(rows)]).toEqual([...row, ...row, ...row]);
    },
  );

  test("stays small for a large page", async () => {
    const png = await blankPageImage({ width: 4000, height: 6000 }, "white");
    expect(png.size).toBeLessThan(20_000);
  });

  test.each([
    [0, 10],
    [10, -1],
    [10.5, 10],
    [2 ** 31, 1],
  ])("rejects a size of %d x %d", async (width, height) => {
    await expect(blankPageImage({ width, height }, "black")).rejects.toThrow(
      RangeError,
    );
  });
});

describe("insertedPageName", () => {
  /** The order with the new page in it. */
  function inserted(order: string[], index: number, taken: string[] = []) {
    return order.toSpliced(index, 0, insertedPageName(order, index, taken));
  }

  test.each([
    ["between two pages", ["012.jpg", "013.jpg"], 1, "012a.png"],
    ["at the end", ["012.jpg", "013.jpg"], 2, "013a.png"],
    ["before the first page", ["001.jpg", "002.jpg"], 0, "000.png"],
    ["before a first page 10", ["p10.jpg"], 0, "p09.png"],
    ["after a blank page", ["012.jpg", "012a.png", "013.jpg"], 2, "012aa.png"],
    ["at the end of a folder", ["a/1.jpg", "b/1.jpg"], 1, "a/1a.png"],
    ["in an empty book", [], 0, "pagea.png"],
  ])("needs no renames %s", (_, order, index, name) => {
    const after = inserted(order, index);
    expect(after[index]).toBe(name);
    expect([...after].sort(comparePagePaths)).toEqual(after);
    expect(planPageRenames(after).size).toBe(0);
  });

  test.each([
    ["before a page 0", ["000.jpg", "001.jpg"], 0],
    ["before a page without a number", ["cover.jpg", "p1.jpg"], 0],
    ["before a blank page", ["012.jpg", "012a.png", "013.jpg"], 1],
    ["in a reordered book", ["003.jpg", "001.jpg", "002.jpg"], 1],
  ])("gives a free name %s, and renaming sorts it", (_, order, index) => {
    const after = inserted(order, index);
    expect(new Set(after).size).toBe(after.length);
    const renames = planPageRenames(after);
    expect(renames.size).toBeGreaterThan(0);
    const names = after.map((page) => renames.get(page) ?? page);
    expect([...names].sort(comparePagePaths)).toEqual(names);
  });

  test("avoids taken names, whatever their case or extension", () => {
    const order = ["P1.jpg", "P2.jpg"];
    expect(insertedPageName(order, 1, ["p1A.webp"])).toBe("P1b.png");
  });

  test("still finds a name when every letter is taken", () => {
    const taken = [..."abcdefghijklmnopqrstuvwxyz"].map((c) => `1${c}.png`);
    expect(insertedPageName(["1.jpg"], 1, taken)).toBe("1z1.png");
  });

  test("throws for a position outside the order", () => {
    expect(() => insertedPageName(["1.jpg"], 2)).toThrow(RangeError);
  });
});
