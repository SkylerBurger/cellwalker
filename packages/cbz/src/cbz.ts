import { BlobReader, ZipReader } from "@zip.js/zip.js";
import type { Entry } from "@zip.js/zip.js";
import { comparePagePaths, isPagePath, mimeTypeFor } from "./pages.js";

export interface CbzPage {
  /** Raw entry filename inside the archive. */
  path: string;
  /** Position in reading order, 0-based. */
  index: number;
  mimeType: string;
  uncompressedSize: number;
}

export interface Cbz {
  readonly pages: readonly CbzPage[];
  close(): Promise<void>;
}

// Reserved for future options.
export type OpenCbzOptions = Record<never, never>;

export type CbzErrorCode = "invalid-zip";

export class CbzError extends Error {
  readonly code: CbzErrorCode;

  constructor(code: CbzErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CbzError";
    this.code = code;
  }
}

/**
 * Open a CBZ and list its pages in reading order. Only the ZIP central
 * directory is read; page data is not touched.
 */
export async function openCbz(
  blob: Blob,
  options: OpenCbzOptions = {},
): Promise<Cbz> {
  void options; // no options yet
  const reader = new ZipReader(new BlobReader(blob), {
    useWebWorkers: false,
  });

  let entries: Entry[];
  try {
    entries = await reader.getEntries();
  } catch (cause) {
    await reader.close().catch(() => undefined);
    throw new CbzError("invalid-zip", "Not a valid ZIP/CBZ file", { cause });
  }

  // Kept for later stages (reading page bytes by path).
  const entriesByPath = new Map<string, Entry>();
  for (const entry of entries) {
    if (!entry.directory && isPagePath(entry.filename)) {
      entriesByPath.set(entry.filename, entry);
    }
  }

  const pages: CbzPage[] = [...entriesByPath.values()]
    .sort((a, b) => comparePagePaths(a.filename, b.filename))
    .map((entry, index) => ({
      path: entry.filename,
      index,
      mimeType: mimeTypeFor(entry.filename),
      uncompressedSize: entry.uncompressedSize,
    }));

  return {
    pages,
    close: () => reader.close(),
  };
}
