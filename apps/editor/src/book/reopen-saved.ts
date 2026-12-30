import {
  openWritableCbz,
  renamePages,
  type WritableCbz,
} from "@panelwalker/cbz";
import type { PageSize } from "@panelwalker/cbz";
import type { Walkthrough } from "@panelwalker/format";
import type { LoadedBook } from "./load-book.js";

/**
 * The book as it is in `blob`, a copy of `book` just saved with some pages
 * renamed, added or left out. `sizes` has the known sizes of the saved pages, so
 * that they are not read again. It and `walkthrough`, the one saved, have the
 * names from before.
 */
export async function reopenSaved(
  book: LoadedBook,
  blob: Blob,
  walkthrough: Walkthrough,
  sizes: ReadonlyMap<string, PageSize>,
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
      [...sizes].map(([path, size]) => [renames.get(path) ?? path, size]),
    ),
    walkthrough: renamePages(walkthrough, renames),
    walkthroughSource: "archive",
    notices: [],
  };
}
