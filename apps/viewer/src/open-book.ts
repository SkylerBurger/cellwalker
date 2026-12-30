import type { LoadOptions, ReaderBook } from "@panelwalker/player";
import type { SavedStart } from "./saved-start.js";

/** A book the viewer can open: readable by the reader, and closable. */
export interface OpenableBook extends ReaderBook {
  close(): void;
}

export interface BookOpenerDeps<B extends OpenableBook> {
  /** Opens a file as a book; rejects (with `CbzError`) if it is not one. */
  openCbz(file: File): Promise<B>;
  /** Looks up where to open the book. Must not reject. */
  findStart(book: B): Promise<SavedStart>;
  reader: { load(book: B, options: LoadOptions): Promise<void> };
  /** Called just before the reader replaces the open book with `book`. */
  onLoading?(book: B, saved: SavedStart): void;
  /** Called once the reader has the book open; its first page may still load. */
  onLoaded?(book: B, file: File, saved: SavedStart): void;
  /**
   * Called when the file could not be opened (the open book stays as it is), or
   * when `reader.load` rejected. `Reader.load` adopts the book before it can
   * reject (it only rethrows errors from the reader's own `onEvent`), so in the
   * latter case the book is showing and stays open; `onLoaded` is not called.
   */
  onError?(error: unknown, file: File): void;
}

/**
 * Returns the function that opens files. A newer open replaces an older one
 * that is still in progress, and the book it replaces is closed once the new
 * one is showing. An open only supersedes older ones once it has a book and
 * starts loading it: a newer file that fails to open changes nothing.
 *
 * A file still being fetched can be passed as a promise. Its place in the order
 * is when it was asked for, not when it arrives. Rejects if the promise does,
 * unless a newer open has started: then nobody is waiting for this one.
 */
export function createBookOpener<B extends OpenableBook>(
  deps: BookOpenerDeps<B>,
): (file: File | Promise<File>) => Promise<boolean> {
  let current: B | null = null;
  let requests = 0;
  /** The newest request that reached the load phase. */
  let loading = 0;

  return async (source) => {
    const request = ++requests;
    let file: File;
    try {
      file = await source;
    } catch (error) {
      if (request === requests) throw error;
      return false;
    }
    let book: B;
    try {
      book = await deps.openCbz(file);
    } catch (error) {
      if (request === requests) deps.onError?.(error, file);
      return false;
    }
    const saved = await deps.findStart(book);
    if (request < loading) {
      book.close();
      return false;
    }
    loading = request;
    deps.onLoading?.(book, saved);
    let failure: { error: unknown } | undefined;
    try {
      await deps.reader.load(book, { start: saved.start });
    } catch (error) {
      failure = { error };
    }
    if (request !== loading) {
      // A newer book has since been handed to the reader, which dropped this.
      book.close();
      return false;
    }
    // The reader holds the book even if load rejected, so it is never closed.
    const previous = current;
    current = book;
    previous?.close();
    if (failure) {
      deps.onError?.(failure.error, file);
      return false;
    }
    deps.onLoaded?.(book, file, saved);
    return true;
  };
}
