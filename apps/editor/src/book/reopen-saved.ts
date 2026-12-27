import {
  openWritableCbz,
  renamePages,
  type WritableCbz,
} from "@cellwalker/cbz";
import type { Walkthrough } from "@cellwalker/format";
import type { LoadedBook } from "./load-book.js";

/**
 * The book as it is in `blob`, a copy of `book` just saved with some pages
 * renamed. The page images did not change, so their known sizes are kept
 * instead of read again. `walkthrough` is the one saved, with the old names.
 */
export async function reopenSaved(
  book: LoadedBook,
  blob: Blob,
  walkthrough: Walkthrough,
  renames: ReadonlyMap<string, string>,
  openCbz: (blob: Blob) => Promise<WritableCbz> = openWritableCbz,
): Promise<LoadedBook> {
  const cbz = await openCbz(blob);
  return {
    ...book,
    cbz,
    file: blob,
    pages: cbz.pages,
    sizes: new Map(
      [...book.sizes].map(([path, size]) => [renames.get(path) ?? path, size]),
    ),
    walkthrough: renamePages(walkthrough, renames),
    walkthroughSource: "archive",
    notices: [],
  };
}
