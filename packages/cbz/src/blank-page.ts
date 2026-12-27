import { crc32 } from "./crc32.js";
import type { PageSize } from "./image-size.js";
import { comparePagePaths, isPagePath, pageExtension } from "./pages.js";

export type BlankPageColor = "white" | "black";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The largest width or height a PNG can have. */
const MAX_PNG_SIDE = 0x7fffffff;

/**
 * A PNG image of one plain color. One bit per pixel, so it is very small
 * whatever its size. Rejects with a `RangeError` if a side is not a positive
 * whole number that a PNG can hold.
 */
export async function blankPageImage(
  size: PageSize,
  color: BlankPageColor,
): Promise<Blob> {
  const { width, height } = size;
  for (const side of [width, height]) {
    if (!Number.isInteger(side) || side < 1 || side > MAX_PNG_SIDE) {
      throw new RangeError(`cannot make a ${width} x ${height} page`);
    }
  }

  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 1; // bits per pixel; the rest (grayscale, no interlace) is 0

  // Each row starts with its filter type, 0 (none).
  const rowLength = 1 + Math.ceil(width / 8);
  const rows = new Uint8Array(rowLength * height);
  if (color === "white") {
    rows.fill(0xff);
    for (let at = 0; at < rows.length; at += rowLength) rows[at] = 0;
  }
  // PNG wants zlib data, which is what "deflate" means here.
  const deflated = await new Response(
    new Blob([rows]).stream().pipeThrough(new CompressionStream("deflate")),
  ).arrayBuffer();

  return new Blob(
    [
      new Uint8Array(PNG_SIGNATURE),
      chunk("IHDR", header),
      chunk("IDAT", new Uint8Array(deflated)),
      chunk("IEND", new Uint8Array()),
    ],
    { type: "image/png" },
  );
}

/** A PNG chunk: length, type, data, then the CRC of type and data. */
function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/**
 * A name for a PNG page to insert at `index` of `pageOrder` (the paths of all
 * pages in reading order). It sorts between its neighbors if there is such a
 * name (`012a.png` after `012.jpg`), so that no other page needs renaming.
 * Otherwise it is only a free name, and saving with the new order renames
 * pages (see `pageRenames`). Never one of `taken`, or a name that differs from
 * one of those or a page only in its case or extension.
 */
export function insertedPageName(
  pageOrder: readonly string[],
  index: number,
  taken: Iterable<string> = [],
): string {
  if (!Number.isInteger(index) || index < 0 || index > pageOrder.length) {
    throw new RangeError(`no position ${index} in the page order`);
  }
  const used = new Set([...pageOrder, ...taken].map(stemKey));
  const previous = pageOrder[index - 1];
  const next = pageOrder[index];
  const isFree = (name: string) => isPagePath(name) && !used.has(stemKey(name));
  const fits = (name: string) =>
    isFree(name) &&
    (previous === undefined || comparePagePaths(previous, name) < 0) &&
    (next === undefined || comparePagePaths(name, next) < 0);

  // Added to the end of a name, a letter sorts right after it. No "-" or the
  // like: that sorts before the "." of the extension, but after the name alone,
  // which is what other readers may compare.
  const base = stemOf(previous ?? next ?? "page");
  const candidates = [..."abcdefghijklmnopqrstuvwxyz"].map(
    (letter) => `${base}${letter}.png`,
  );
  if (previous === undefined && next !== undefined) {
    const before = numberBefore(base);
    if (before !== undefined) candidates.unshift(`${before}.png`);
  }
  const name = candidates.find(fits) ?? candidates.find(isFree);
  if (name !== undefined) return name;

  // Ends: only so many names are used.
  for (let n = 1; ; n++) {
    const numbered = `${base}z${n}.png`;
    if (isFree(numbered)) return numbered;
  }
}

const stemOf = (path: string) =>
  path.slice(0, path.length - pageExtension(path).length);

const stemKey = (path: string) => stemOf(path).toLowerCase();

/** `p001` for `p002`: the number at the end less one, at the same width. */
function numberBefore(stem: string): string | undefined {
  const digits = /[0-9]+$/.exec(stem)?.[0];
  if (digits === undefined || /^0+$/.test(digits)) return undefined;
  const number = String(BigInt(digits) - 1n).padStart(digits.length, "0");
  return stem.slice(0, stem.length - digits.length) + number;
}
