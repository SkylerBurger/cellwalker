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

function segments(path: string): string[] {
  return path.split(/[/\\]/);
}

function extensionOf(path: string): string {
  const name = segments(path).at(-1) ?? "";
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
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

/** MIME type for a page path. Only meaningful when `isPagePath(path)` is true. */
export function mimeTypeFor(path: string): string {
  return MIME_TYPES[extensionOf(path)] ?? "application/octet-stream";
}

/** Natural, segment-by-segment, case-insensitive ordering of page paths. */
export function comparePagePaths(a: string, b: string): number {
  const pa = segments(a);
  const pb = segments(b);
  const shared = Math.min(pa.length, pb.length);
  for (let i = 0; i < shared; i++) {
    const result = collator.compare(pa[i] as string, pb[i] as string);
    if (result !== 0) return result;
  }
  if (pa.length !== pb.length) return pa.length - pb.length;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
