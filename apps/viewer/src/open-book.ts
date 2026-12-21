import type { ReaderBook } from "@cellwalker/player";

/** A book the viewer can open: readable by the reader, and closable. */
export interface OpenableBook extends ReaderBook {
  close(): void;
}

export interface BookOpenerDeps<B extends OpenableBook> {
  /** Opens a file as a book; rejects (with `CbzError`) if it is not one. */
  openCbz(file: File): Promise<B>;
  reader: { load(book: B): Promise<void> };
  /** Called just before the reader replaces the open book with `book`. */
  onLoading?(book: B, file: File): void;
  /**
   * Called once the reader has loaded the book. The seam for restoring a saved
   * reading position.
   */
  onLoaded?(book: B, file: File): void;
  /** Called when the file could not be opened; the open book stays as it is. */
  onError?(error: unknown, file: File): void;
}

/**
 * Returns the function that opens files. A newer open replaces an older one
 * that is still in progress, and the book it replaces is closed once the new
 * one is showing.
 */
export function createBookOpener<B extends OpenableBook>(
  deps: BookOpenerDeps<B>,
): (file: File) => Promise<boolean> {
  let current: B | null = null;
  let requests = 0;

  return async (file) => {
    const request = ++requests;
    let book: B;
    try {
      book = await deps.openCbz(file);
    } catch (error) {
      if (request === requests) deps.onError?.(error, file);
      return false;
    }
    if (request !== requests) {
      book.close();
      return false;
    }
    deps.onLoading?.(book, file);
    try {
      await deps.reader.load(book);
    } catch (error) {
      book.close();
      if (request === requests) deps.onError?.(error, file);
      return false;
    }
    if (request !== requests) {
      book.close();
      return false;
    }
    const previous = current;
    current = book;
    previous?.close();
    deps.onLoaded?.(book, file);
    return true;
  };
}
