import type { Walkthrough } from "@panelwalker/format";
import type { LoadedBook } from "./load-book.js";

type Book = Pick<LoadedBook, "cbz" | "pages">;

const pagePaths = (book: Book) => new Set(book.pages.map((p) => p.path));

/**
 * The walkthrough with the current hash of every page the book has, so that a
 * later import can tell whether the pages still match. A page that can't be
 * read gets none.
 */
export async function withPageHashes(
  book: Book,
  walkthrough: Walkthrough,
): Promise<Walkthrough> {
  const inBook = pagePaths(book);
  const pages: Walkthrough["pages"] = [];
  // One at a time, to bound memory.
  for (const page of walkthrough.pages) {
    if (!inBook.has(page.file)) {
      pages.push(page);
      continue;
    }
    const copy = { ...page };
    delete copy.sha256;
    try {
      copy.sha256 = await book.cbz.hashPage(page.file);
    } catch {
      // Left out.
    }
    pages.push(copy);
  }
  return { ...walkthrough, pages };
}

/** How many listed pages have a hash that is not that of the book's page. */
export async function countChangedPages(
  book: Book,
  walkthrough: Walkthrough,
): Promise<number> {
  const inBook = pagePaths(book);
  let changed = 0;
  for (const { file, sha256 } of walkthrough.pages) {
    if (!sha256 || !inBook.has(file)) continue;
    try {
      if ((await book.cbz.hashPage(file)) !== sha256.toLowerCase()) changed++;
    } catch {
      // Can't be compared.
    }
  }
  return changed;
}
