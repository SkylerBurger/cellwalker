import { BlobReader, ZipReader } from "@zip.js/zip.js";
import { describe, expect, test } from "vitest";
import { locateStoredData, type StoredEntryInfo } from "./stored.js";
import { makeCbz } from "./test/make-cbz.js";

const bytes = (n: number, seed = 1): Uint8Array<ArrayBuffer> =>
  new Uint8Array(n).map((_, i) => (i * seed + 7) % 256);

async function entriesOf(blob: Blob) {
  const reader = new ZipReader(new BlobReader(blob));
  const entries = await reader.getEntries();
  await reader.close();
  return entries;
}

function localHeader(opts: {
  method?: number;
  flags?: number;
  signature?: number;
  crc?: number;
  compressed?: number;
  uncompressed?: number;
  nameLen?: number;
  extraLen?: number;
  /** The extra field's bytes, in place of `extraLen` zeros. */
  extra?: Uint8Array;
}): Uint8Array<ArrayBuffer> {
  const { method = 0, flags = 0, signature = 0x04034b50 } = opts;
  const nameLen = opts.nameLen ?? 1;
  const extraLen = opts.extra?.length ?? opts.extraLen ?? 0;
  const out = new Uint8Array(30 + nameLen + extraLen);
  const v = new DataView(out.buffer);
  v.setUint32(0, signature, true);
  v.setUint16(6, flags, true);
  v.setUint16(8, method, true);
  v.setUint32(14, opts.crc ?? 0, true);
  v.setUint32(18, opts.compressed ?? 0, true);
  v.setUint32(22, opts.uncompressed ?? 0, true);
  v.setUint16(26, nameLen, true);
  v.setUint16(28, extraLen, true);
  if (opts.extra) out.set(opts.extra, 30 + nameLen);
  return out;
}

function craft(
  header: Uint8Array<ArrayBuffer>,
  data: Uint8Array<ArrayBuffer>,
  lead = 0,
): Blob {
  return new Blob([new Uint8Array(lead), header, data]);
}

const info = (
  offset: number,
  size: number,
  method = 0,
  extra: Partial<StoredEntryInfo> = {},
): StoredEntryInfo => ({
  offset,
  compressionMethod: method,
  compressedSize: size,
  rawBitFlag: 0,
  signature: 0,
  uncompressedSize: size,
  ...extra,
});

describe("locateStoredData", () => {
  test("locates data in a zip.js stored archive", async () => {
    const a = bytes(10000, 3);
    const b = bytes(7000, 5);
    const blob = await makeCbz(
      [
        { path: "a.bin", data: a },
        { path: "dir/b.bin", data: b },
      ],
      { compress: false },
    );
    const full = new Uint8Array(await blob.arrayBuffer());
    const [ea, eb] = await entriesOf(blob);
    for (const [entry, data] of [
      [ea!, a],
      [eb!, b],
    ] as const) {
      const r = await locateStoredData(blob, entry);
      expect(r).toBeDefined();
      expect(full.slice(r!.dataStart, r!.dataStart + data.length)).toEqual(
        data,
      );
      expect(r!.head.length).toBeGreaterThan(0);
      expect(r!.head.length).toBeLessThanOrEqual(4096);
      expect(r!.head).toEqual(data.slice(0, r!.head.length));
    }
  });

  test("small entry gives a head capped at its size", async () => {
    const blob = await makeCbz([{ path: "a", data: bytes(100) }], {
      compress: false,
    });
    const [e] = await entriesOf(blob);
    const r = await locateStoredData(blob, e!);
    expect(r!.head).toEqual(bytes(100));
  });

  test("long name and extra force a second read", async () => {
    const data = bytes(500, 9);
    const header = localHeader({ nameLen: 200, extraLen: 5000 });
    const blob = craft(header, data, 17);
    const r = await locateStoredData(blob, info(17, 500));
    expect(r!.dataStart).toBe(17 + header.length);
    expect(r!.head).toEqual(data);
  });

  test("header ending inside the first read gives a short head", async () => {
    const data = bytes(9000, 9);
    const header = localHeader({ nameLen: 100, extraLen: 100 });
    const r = await locateStoredData(craft(header, data), info(0, 9000));
    expect(r!.dataStart).toBe(230);
    expect(r!.head.length).toBe(4096 - 200);
    expect(r!.head).toEqual(data.slice(0, 4096 - 200));
  });

  test("zero-size entry gives an empty head", async () => {
    const header = localHeader({ nameLen: 3 });
    const r = await locateStoredData(
      craft(header, new Uint8Array(0)),
      info(0, 0),
    );
    expect(r).toEqual({ dataStart: 33, head: new Uint8Array(0) });
    const far = localHeader({ extraLen: 6000 });
    const r2 = await locateStoredData(
      craft(far, new Uint8Array(0)),
      info(0, 0),
    );
    expect(r2!.head.length).toBe(0);
  });

  test("bad signature", async () => {
    const blob = craft(localHeader({ signature: 0x12345678 }), bytes(50));
    expect(await locateStoredData(blob, info(0, 50))).toBeUndefined();
  });

  test("truncated header", async () => {
    const blob = new Blob([localHeader({}).subarray(0, 20)]);
    expect(await locateStoredData(blob, info(0, 0))).toBeUndefined();
  });

  test("local method mismatch", async () => {
    const blob = craft(localHeader({ method: 8 }), bytes(50));
    expect(await locateStoredData(blob, info(0, 50))).toBeUndefined();
  });

  test("encrypted flag", async () => {
    const blob = craft(localHeader({ flags: 1 }), bytes(50));
    expect(await locateStoredData(blob, info(0, 50))).toBeUndefined();
  });

  test("entry method not stored", async () => {
    const blob = craft(localHeader({}), bytes(50));
    expect(await locateStoredData(blob, info(0, 50, 8))).toBeUndefined();
  });

  test("data running past the blob end", async () => {
    const blob = craft(localHeader({}), bytes(50));
    expect(await locateStoredData(blob, info(0, 51))).toBeUndefined();
  });

  test("invalid offsets", async () => {
    const blob = craft(localHeader({}), bytes(50));
    expect(await locateStoredData(blob, info(-1, 50))).toBeUndefined();
    expect(await locateStoredData(blob, info(1.5, 50))).toBeUndefined();
    expect(await locateStoredData(blob, info(2 ** 60, 50))).toBeUndefined();
  });

  test("read errors give undefined", async () => {
    const blob = {
      size: 100,
      slice: () => ({
        arrayBuffer: () => Promise.reject(new Error("boom")),
      }),
    } as unknown as Blob;
    expect(await locateStoredData(blob, info(0, 10))).toBeUndefined();
  });

  describe("local/central consistency", () => {
    const data = bytes(50);
    const crc = 0xdeadbeef;
    const run = (
      local: Parameters<typeof localHeader>[0],
      extra: Partial<StoredEntryInfo> = {},
    ) =>
      locateStoredData(
        craft(localHeader(local), data),
        info(0, 50, 0, { signature: crc, ...extra }),
      );

    test("flag mismatch under the mask", async () => {
      expect(await run({ flags: 0x800 })).toBeUndefined();
      expect(await run({ flags: 0x8 })).toBeUndefined();
      expect(await run({}, { rawBitFlag: 0x800 })).toBeUndefined();
    });

    test("flag difference outside the mask is fine", async () => {
      expect(await run({ flags: 0x2 })).toBeDefined();
      expect(await run({}, { rawBitFlag: 0x2 })).toBeDefined();
    });

    test("local CRC differs", async () => {
      expect(
        await run({ crc: 0x1234, compressed: 50, uncompressed: 50 }),
      ).toBeUndefined();
    });

    test("local compressed or uncompressed size differs", async () => {
      expect(
        await run({ crc, compressed: 49, uncompressed: 50 }),
      ).toBeUndefined();
      expect(
        await run({ crc, compressed: 50, uncompressed: 51 }),
      ).toBeUndefined();
    });

    test("undefined central CRC counts as a mismatch", async () => {
      expect(
        await run(
          { crc, compressed: 50, uncompressed: 50 },
          { signature: undefined },
        ),
      ).toBeUndefined();
    });

    test("matching non-zero local CRC and sizes are located", async () => {
      expect(
        await run({ crc, compressed: 50, uncompressed: 50 }),
      ).toBeDefined();
    });

    test("zero local CRC and sizes without a data descriptor", async () => {
      expect(await run({})).toBeDefined();
    });

    test("data descriptor bit with zero local sizes", async () => {
      expect(await run({ flags: 0x8 }, { rawBitFlag: 0x8 })).toBeDefined();
    });

    test("data descriptor bit skips the CRC/size comparison", async () => {
      expect(
        await run(
          { flags: 0x8, crc: 1, compressed: 2, uncompressed: 3 },
          {
            rawBitFlag: 0x8,
          },
        ),
      ).toBeDefined();
    });

    describe("ZIP64 local sizes", () => {
      const MAX = 0xffffffff;
      const both = { crc, compressed: MAX, uncompressed: MAX };

      /** An extra field record of 8-byte values. */
      function record(id: number, ...values: (number | bigint)[]) {
        const out = new Uint8Array(4 + values.length * 8);
        const v = new DataView(out.buffer);
        v.setUint16(0, id, true);
        v.setUint16(2, values.length * 8, true);
        values.forEach((n, i) => v.setBigUint64(4 + i * 8, BigInt(n), true));
        return out;
      }
      const join = (...parts: Uint8Array[]) =>
        new Uint8Array(parts.flatMap((part) => [...part]));

      test("are read from the extra field", async () => {
        const extra = record(1, 50, 50);
        const r = await run({ ...both, extra });
        expect(r).toEqual({ dataStart: 31 + extra.length, head: data });
      });

      test("are found among other records", async () => {
        const extra = join(record(0x7777, 9), record(1, 50, 50), record(0x55));
        expect((await run({ ...both, extra }))?.head).toEqual(data);
      });

      test("only the size that needs it is taken from the record", async () => {
        const extra = record(1, 50);
        expect(
          await run({ crc, compressed: 50, uncompressed: MAX, extra }),
        ).toBeDefined();
        expect(
          await run({ crc, compressed: MAX, uncompressed: 50, extra }),
        ).toBeDefined();
      });

      test.each<[string, Uint8Array | undefined]>([
        ["no extra field", undefined],
        ["no ZIP64 record", record(0x7777, 50, 50)],
        ["a record too short for both sizes", record(1, 50)],
        [
          "a short record followed by another",
          join(record(1, 50), record(0x7777, 50)),
        ],
        ["two ZIP64 records", join(record(1, 50, 50), record(1, 50, 50))],
        ["a different uncompressed size", record(1, 51, 50)],
        ["a different compressed size", record(1, 50, 49)],
        ["a size past 2^53", record(1, 50, 2n ** 63n + 50n)],
        ["stray bytes after the record", join(record(1, 50, 50), bytes(2))],
        ["a record running past the field", record(1, 50, 50).slice(0, 18)],
      ])("fall back with %s", async (_name, extra) => {
        expect(
          await run({ ...both, ...(extra ? { extra } : {}) }),
        ).toBeUndefined();
      });

      test("fall back when the CRC differs", async () => {
        expect(
          await run({ ...both, crc: 1, extra: record(1, 50, 50) }),
        ).toBeUndefined();
      });

      test("fall back when the extra field is not in the first read", async () => {
        const extra = join(
          record(0x7777, ...Array<number>(600).fill(0)),
          record(1, 50, 50),
        );
        expect(await run({ ...both, extra })).toBeUndefined();
      });
    });
  });
});
