import type { SavedPosition } from "./position-store.js";

/** What is known about a book's reading position before it is loaded. */
export interface SavedStart {
  /** Undefined if it could not be read; positions are not saved then. */
  fingerprint?: string;
  /** Where the reader left the book. */
  start?: SavedPosition;
}

/**
 * Looks up where the reader left `book`, with `savedAt` giving the position for
 * a fingerprint. Reads no pages and never rejects.
 */
export async function findSavedStart(
  book: { fingerprint(): Promise<string> },
  savedAt: (fingerprint: string) => SavedPosition | undefined,
): Promise<SavedStart> {
  try {
    const fingerprint = await book.fingerprint();
    return { fingerprint, start: savedAt(fingerprint) };
  } catch {
    return {};
  }
}
