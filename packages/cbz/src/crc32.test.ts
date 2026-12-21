import { BlobReader, ZipReader } from "@zip.js/zip.js";
import { describe, expect, test } from "vitest";
import { crc32 } from "./crc32.js";
import { makeCbz } from "./test/make-cbz.js";

const enc = (s: string) => new TextEncoder().encode(s);

describe("crc32", () => {
  test.each([
    ["", 0],
    ["123456789", 0xcbf43926],
    ["The quick brown fox jumps over the lazy dog", 0x414fa339],
  ])("known vector %j", (input, expected) => {
    expect(crc32(enc(input))).toBe(expected);
  });

  test("incremental equals one-shot", () => {
    const bytes = new Uint8Array(10000).map((_, i) => (i * 31) % 251);
    const split = crc32(bytes.subarray(3000), crc32(bytes.subarray(0, 3000)));
    expect(split).toBe(crc32(bytes));
  });

  test("matches the CRC zip.js writes", async () => {
    const data = new Uint8Array(5000).map((_, i) => (i * 7) % 256);
    const blob = await makeCbz([{ path: "a.bin", data }], { compress: false });
    const reader = new ZipReader(new BlobReader(blob));
    const [entry] = await reader.getEntries();
    await reader.close();
    expect(crc32(data)).toBe(entry!.signature);
  });
});
