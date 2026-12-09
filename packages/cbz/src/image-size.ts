export interface PageSize {
  width: number;
  height: number;
}

export type ParseResult = PageSize | "need-more" | undefined;

const NEED_MORE = "need-more" as const;

function u16be(b: Uint8Array, i: number): number {
  return ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
}
function u16le(b: Uint8Array, i: number): number {
  return (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
}
function u24le(b: Uint8Array, i: number): number {
  return u16le(b, i) | ((b[i + 2] ?? 0) << 16);
}
function u32be(b: Uint8Array, i: number): number {
  return (u16be(b, i) * 0x10000 + u16be(b, i + 2)) >>> 0;
}
function u32le(b: Uint8Array, i: number): number {
  return (u16le(b, i) + u16le(b, i + 2) * 0x10000) >>> 0;
}

function matches(b: Uint8Array, at: number, expected: readonly number[]) {
  return expected.every((v, i) => b[at + i] === v);
}
function ascii(text: string): number[] {
  return [...text].map((c) => c.charCodeAt(0));
}

/**
 * Compare `expected` against `bytes` at `at`. Returns "need-more" if the
 * bytes end while still matching, `false` on mismatch, `true` on match.
 */
function check(
  bytes: Uint8Array,
  at: number,
  expected: readonly number[],
): boolean | typeof NEED_MORE {
  for (let i = 0; i < expected.length; i++) {
    const b = bytes[at + i];
    if (b === undefined) return NEED_MORE;
    if (b !== expected[i]) return false;
  }
  return true;
}

function sized(width: number, height: number): ParseResult {
  return width > 0 && height > 0 ? { width, height } : undefined;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const GIF87 = ascii("GIF87a");
const GIF89 = ascii("GIF89a");
const RIFF = ascii("RIFF");
const WEBP = ascii("WEBP");

function parsePng(b: Uint8Array): ParseResult {
  const ihdr = check(b, 12, ascii("IHDR"));
  if (ihdr !== true) return ihdr === false ? undefined : NEED_MORE;
  if (b.length < 24) return NEED_MORE;
  return sized(u32be(b, 16), u32be(b, 20));
}

function parseGif(b: Uint8Array): ParseResult {
  if (b.length < 10) return NEED_MORE;
  return sized(u16le(b, 6), u16le(b, 8));
}

function parseWebp(b: Uint8Array): ParseResult {
  if (b.length < 16) return NEED_MORE;
  const fourcc = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
  switch (fourcc) {
    case "VP8 ": {
      if (b.length < 30) return NEED_MORE;
      if (!matches(b, 23, [0x9d, 0x01, 0x2a])) return undefined;
      return sized(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff);
    }
    case "VP8L": {
      if (b.length < 25) return NEED_MORE;
      if (b[20] !== 0x2f) return undefined;
      const bits = u32le(b, 21);
      return sized((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    case "VP8X": {
      if (b.length < 30) return NEED_MORE;
      return sized(u24le(b, 24) + 1, u24le(b, 27) + 1);
    }
    default:
      return undefined;
  }
}

/**
 * Read the EXIF Orientation tag from an APP1 segment payload (starting at the
 * `Exif\0\0` identifier, ending at the segment end). Malformed data yields
 * `undefined`.
 */
function exifOrientation(b: Uint8Array, start: number, end: number) {
  const tiff = start + 6;
  if (end - tiff < 8) return undefined;
  const little = b[tiff] === 0x49 && b[tiff + 1] === 0x49;
  const big = b[tiff] === 0x4d && b[tiff + 1] === 0x4d;
  if (!little && !big) return undefined;
  const u16 = (i: number) => (little ? u16le(b, i) : u16be(b, i));
  const u32 = (i: number) => (little ? u32le(b, i) : u32be(b, i));
  if (u16(tiff + 2) !== 42) return undefined;
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > end) return undefined;
  const count = u16(ifd);
  for (let n = 0; n < count; n++) {
    const entry = ifd + 2 + n * 12;
    if (entry + 12 > end) return undefined;
    if (u16(entry) === 0x0112) {
      if (u16(entry + 2) !== 3 || u32(entry + 4) !== 1) return undefined;
      return u16(entry + 8);
    }
  }
  return undefined;
}

function parseJpeg(b: Uint8Array): ParseResult {
  let pos = 2;
  let orientation: number | undefined;
  let sawExif = false;
  for (;;) {
    if (pos >= b.length) return NEED_MORE;
    if (b[pos] !== 0xff) return undefined;
    // Skip fill bytes (any number of 0xFF before the marker code).
    while (b[pos + 1] === 0xff) pos++;
    const marker = b[pos + 1];
    if (marker === undefined) return NEED_MORE;
    if (marker === 0x00) return undefined;
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      pos += 2; // standalone markers carry no length
      continue;
    }
    if (marker === 0xd8 || marker === 0xd9 || marker === 0xda) {
      return undefined; // end/scan before any frame header
    }
    if (pos + 4 > b.length) return NEED_MORE;
    const length = u16be(b, pos + 2);
    if (length < 2) return undefined;
    const end = pos + 2 + length;

    const isSof =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc;
    if (isSof) {
      if (pos + 9 > b.length) return NEED_MORE;
      const height = u16be(b, pos + 5);
      const width = u16be(b, pos + 7);
      if (width === 0 || height === 0) return undefined;
      if (orientation !== undefined && orientation >= 5 && orientation <= 8) {
        return { width: height, height: width };
      }
      return { width, height };
    }

    if (marker === 0xe1 && !sawExif && length >= 8) {
      const id = check(b, pos + 4, ascii("Exif\0\0"));
      if (id === NEED_MORE) return NEED_MORE;
      if (id) {
        if (end > b.length) return NEED_MORE;
        sawExif = true;
        orientation = exifOrientation(b, pos + 4, end);
      }
    }
    pos = end;
  }
}

/**
 * Read an image's pixel size from its header, without decoding.
 *
 * Returns `"need-more"` when `bytes` is a valid prefix of a supported format
 * but too short to decide, and `undefined` for unknown formats or invalid
 * headers. Supports PNG, GIF, WebP (VP8, VP8L, VP8X) and JPEG (with EXIF
 * orientation applied, as browsers display it). AVIF is not supported
 * (it needs ISOBMFF box parsing) and yields `undefined`.
 */
export function parseImageSize(bytes: Uint8Array): ParseResult {
  const first = bytes[0];
  if (first === undefined) return NEED_MORE;
  const candidates: [readonly number[], (b: Uint8Array) => ParseResult][] = [
    [PNG_SIG, parsePng],
    [GIF87, parseGif],
    [GIF89, parseGif],
    [[0xff, 0xd8], parseJpeg],
  ];
  let prefix = false;
  for (const [sig, parse] of candidates) {
    const m = check(bytes, 0, sig);
    if (m === true) return parse(bytes);
    if (m === NEED_MORE) prefix = true;
  }
  // RIFF....WEBP: bytes 4-7 are the chunk size and can be anything.
  const riff = check(bytes, 0, RIFF);
  if (riff === NEED_MORE) return NEED_MORE;
  if (riff === true) {
    const webp = check(bytes, 8, WEBP);
    if (webp === NEED_MORE) return NEED_MORE;
    if (webp === true) return parseWebp(bytes);
    return undefined;
  }
  return prefix ? NEED_MORE : undefined;
}
