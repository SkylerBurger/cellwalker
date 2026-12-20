const BOOK_EXTENSION = /\.(cbz|zip)$/i;

export const BOOK_FILE_ACCEPT = ".cbz,.zip";

/** The first .cbz or .zip file, ignoring the rest. */
export function pickBookFile<T extends { name: string }>(
  files: Iterable<T> | ArrayLike<T> | null | undefined,
): T | undefined {
  if (!files) return undefined;
  return Array.from(files).find((f) => BOOK_EXTENSION.test(f.name));
}

/** True if a drag carries files (not text or a link). */
export function isFileDrag(
  dataTransfer:
    { types: ArrayLike<string> | readonly string[] } | null | undefined,
): boolean {
  return dataTransfer
    ? Array.from(dataTransfer.types).includes("Files")
    : false;
}
