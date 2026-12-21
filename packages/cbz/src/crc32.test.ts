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

describe("crc32 slicing-by-8", () => {
  // Simple byte-at-a-time reference (bitwise, no tables).
  function reference(bytes: Uint8Array): number {
    let c = ~0;
    for (const b of bytes) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return ~c >>> 0;
  }
  const pseudo = (n: number) => {
    let x = 12345;
    return new Uint8Array(n).map(
      () => ((x = (x * 1103515245 + 12345) >>> 0) >>> 16) & 0xff,
    );
  };

  test.each(Array.from({ length: 18 }, (_, n) => n))(
    "length %i matches reference",
    (n) => {
      const bytes = pseudo(n);
      expect(crc32(bytes)).toBe(reference(bytes));
    },
  );

  test("random 1 MiB matches reference", () => {
    const bytes = pseudo(1 << 20);
    expect(crc32(bytes)).toBe(reference(bytes));
  });

  test("works on an unaligned subarray with a prev seed", () => {
    const bytes = pseudo(1000);
    const sub = bytes.subarray(3, 997);
    expect(crc32(sub.subarray(5), crc32(sub.subarray(0, 5)))).toBe(
      reference(sub),
    );
  });
});
