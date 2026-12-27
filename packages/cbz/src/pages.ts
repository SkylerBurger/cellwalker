const MIME_TYPES: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
};

const collator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

/** Path segments, minus `.` segments. A trailing `/` leaves a final `""`. */
function segments(path: string): string[] {
  return path.split(/[/\\]/).filter((part) => part !== ".");
}

function extensionOf(path: string): string {
  const name = segments(path).at(-1) ?? "";
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/** The extension at the end of a page path as written, with its dot. */
export function pageExtension(path: string): string {
  return /\.[^./\\]*$/.exec(path)?.[0] ?? "";
}

/** True for image entries that are comic pages (not folders, junk, or other files). */
export function isPagePath(path: string): boolean {
  const parts = segments(path);
  if (parts.at(-1) === "") return false; // directory entry
  if (parts.some((part) => part === "__MACOSX" || part.startsWith("."))) {
    return false;
  }
  return Object.hasOwn(MIME_TYPES, extensionOf(path));
}

/** Image types that other comic readers may show, but that are not pages here. */
const OTHER_IMAGES =
  /\.(?:bmp|dib|djvu?|hei[cf]|j2k|jfif|jp2|jpe|jxl|jxr|svg|tiff?|tga)$/i;

/**
 * True if `path` would be a page if this package could show its type. Other
 * tools may count such a file when they number the pages.
 */
export function isUnlistedImage(path: string): boolean {
  return (
    OTHER_IMAGES.test(path) && isPagePath(path.replace(OTHER_IMAGES, ".jpg"))
  );
}

/** MIME type for a page path. Only meaningful when `isPagePath(path)` is true. */
export function mimeTypeFor(path: string): string {
  return MIME_TYPES[extensionOf(path)] ?? "application/octet-stream";
}

/**
 * Reading order of page paths, segment by segment. At each shared segment a
 * file sorts before a folder; otherwise segments compare naturally and
 * case-insensitively. Case-variant folders (`Ch1`, `ch1`) are told apart by a
 * plain code-unit comparison so their pages never interleave.
 */
export function comparePagePaths(a: string, b: string): number {
  const pa = segments(a);
  const pb = segments(b);
  const shared = Math.min(pa.length, pb.length);
  for (let i = 0; i < shared; i++) {
    const partA = pa[i] as string;
    const partB = pb[i] as string;
    const fileA = i === pa.length - 1;
    const fileB = i === pb.length - 1;
    if (fileA !== fileB) return fileA ? -1 : 1;
    const result = collator.compare(partA, partB);
    if (result !== 0) return result;
    if (!fileA && partA !== partB) return partA < partB ? -1 : 1;
  }
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
