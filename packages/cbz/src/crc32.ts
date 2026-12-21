// Slicing-by-8: eight 256-entry tables fold 8 bytes per iteration with
// independent lookups instead of one dependent lookup per byte (~2x faster on
// large stored pages). Tables are Int32Arrays of signed values: in benchmarks
// they edged out PACKED_SMI arrays (the zip.js choice), 61 vs 67 ms per 64 MiB.
const TABLES: Int32Array[] = (() => {
  const t0 = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t0[n] = c | 0;
  }
  const tables = [t0];
  for (let k = 1; k < 8; k++) {
    const prev = tables[k - 1]!;
    tables.push(prev.map((c) => t0[c & 0xff]! ^ (c >>> 8)));
  }
  return tables;
})();
const [T0, T1, T2, T3, T4, T5, T6, T7] = TABLES as [
  Int32Array,
  Int32Array,
  Int32Array,
  Int32Array,
  Int32Array,
  Int32Array,
  Int32Array,
  Int32Array,
];

/**
 * CRC-32 (IEEE 802.3, as used by ZIP). Pass the previous result as `prev` to
 * continue over further chunks: `crc32(b, crc32(a)) === crc32(concat(a, b))`.
 */
export function crc32(bytes: Uint8Array, prev = 0): number {
  let c = ~prev;
  const n = bytes.length;
  let i = 0;
  // DataView reads unaligned little-endian words as int32 without boxing.
  const view = new DataView(bytes.buffer, bytes.byteOffset, n);
  for (const end = n - 8; i <= end; i += 8) {
    const a = c ^ view.getInt32(i, true);
    const b = view.getInt32(i + 4, true);
    c =
      T7[a & 0xff]! ^
      T6[(a >>> 8) & 0xff]! ^
      T5[(a >>> 16) & 0xff]! ^
      T4[a >>> 24]! ^
      T3[b & 0xff]! ^
      T2[(b >>> 8) & 0xff]! ^
      T1[(b >>> 16) & 0xff]! ^
      T0[b >>> 24]!;
  }
  for (; i < n; i++) c = T0[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}
