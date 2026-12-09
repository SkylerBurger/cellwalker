/** Minimal valid image headers with given sizes, for tests. */

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const be16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const be32 = (n: number) => [...be16(n >>> 16), ...be16(n & 0xffff)];
const le16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const le24 = (n: number) => [...le16(n & 0xffff), (n >> 16) & 0xff];
const le32 = (n: number) => [...le16(n & 0xffff), ...le16(n >>> 16)];

export function png(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...be32(13),
    ...ascii("IHDR"),
    ...be32(width),
    ...be32(height),
    8,
    6,
    0,
    0,
    0, // depth, color type, compression, filter, interlace
    0,
    0,
    0,
    0, // CRC (unchecked)
  ]);
}

export function gif(width: number, height: number): Uint8Array {
  return new Uint8Array([
    ...ascii("GIF89a"),
    ...le16(width),
    ...le16(height),
    0,
    0,
    0,
  ]);
}

function riff(chunk: number[]): Uint8Array {
  return new Uint8Array([
    ...ascii("RIFF"),
    ...le32(chunk.length + 4),
    ...ascii("WEBP"),
    ...chunk,
  ]);
}

export function webpLossy(width: number, height: number): Uint8Array {
  return riff([
    ...ascii("VP8 "),
    ...le32(10),
    0,
    0,
    0, // frame tag
    0x9d,
    0x01,
    0x2a,
    ...le16(width),
    ...le16(height),
  ]);
}

export function webpLossless(width: number, height: number): Uint8Array {
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  return riff([...ascii("VP8L"), ...le32(5), 0x2f, ...le32(bits >>> 0)]);
}

export function webpExtended(width: number, height: number): Uint8Array {
  return riff([
    ...ascii("VP8X"),
    ...le32(10),
    0,
    0,
    0,
    0, // flags + reserved
    ...le24(width - 1),
    ...le24(height - 1),
  ]);
}

export interface JpegOptions {
  progressive?: boolean;
  /** EXIF orientation value to embed in an APP1 segment. */
  orientation?: number;
  byteOrder?: "II" | "MM";
  /** Corrupt the EXIF payload so it cannot be parsed. */
  malformedExif?: boolean;
}

function segment(marker: number, payload: number[]): number[] {
  return [0xff, marker, ...be16(payload.length + 2), ...payload];
}

function exifSegment(
  orientation: number,
  order: "II" | "MM",
  malformed: boolean,
): number[] {
  const le = order === "II";
  const u16 = le ? le16 : be16;
  const u32 = le ? le32 : be32;
  const tiff = [
    ...ascii(order),
    ...u16(42),
    ...u32(8),
    ...u16(1), // one IFD entry
    ...u16(0x0112),
    ...u16(3), // SHORT
    ...u32(1),
    ...u16(orientation),
    0,
    0,
    ...u32(0), // next IFD
  ];
  const payload = [...ascii("Exif"), 0, 0, ...tiff];
  return segment(0xe1, malformed ? payload.slice(0, 18) : payload);
}

export function jpeg(
  width: number,
  height: number,
  options: JpegOptions = {},
): Uint8Array {
  const bytes = [
    0xff,
    0xd8,
    ...segment(0xe0, [...ascii("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...(options.orientation === undefined
      ? []
      : exifSegment(
          options.orientation,
          options.byteOrder ?? "II",
          options.malformedExif ?? false,
        )),
    ...segment(0xdb, [0, ...new Array<number>(64).fill(16)]), // DQT
    ...segment(0xc4, [0x00, ...new Array<number>(28).fill(1)]), // DHT
    0xff,
    0xff, // fill bytes before the marker
    options.progressive ? 0xc2 : 0xc0,
    ...be16(17),
    8,
    ...be16(height),
    ...be16(width),
    3,
    1,
    0x22,
    0,
    2,
    0x11,
    1,
    3,
    0x11,
    1,
  ];
  return new Uint8Array(bytes);
}
