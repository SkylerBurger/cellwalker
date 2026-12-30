import {
  ERR_ENCRYPTED,
  ERR_UNSUPPORTED_COMPRESSION,
  ERR_UNSUPPORTED_ENCRYPTION,
  getSupportedCompressionMethods,
  ZipReader,
  // The core entry without the wasm/worker codec fallback: deflate uses the
  // browser's native (De)CompressionStream. Keeps the viewer bundle small.
} from "@zip.js/zip.js/lib/zip-core-custom.js";
import type { Entry, FileEntry } from "@zip.js/zip.js/lib/zip-core-custom.js";
import { parseWalkthrough } from "@panelwalker/format";
import type { ParseResult } from "@panelwalker/format";
import { isWalkthroughPath, WALKTHROUGH_ENTRY } from "./constants.js";
import { sha256Hex } from "./sha256.js";
import { parseImageSize } from "./image-size.js";
import { crc32 } from "./crc32.js";
import { locateStoredData } from "./stored.js";
import { TailReader } from "./tail-reader.js";
import type { PageSize } from "./image-size.js";
import { comparePagePaths, isPagePath, mimeTypeFor } from "./pages.js";

export interface CbzPage {
  /** Raw entry filename inside the archive. */
  path: string;
  /** Position in reading order, 0-based. */
  index: number;
  mimeType: string;
  uncompressedSize: number;
}

/** Read access to an open CBZ. See `openWritableCbz` for writing. */
export interface Cbz {
  readonly pages: readonly CbzPage[];
  /**
   * Read one page's bytes. Accepts a page or its path. Rejects with a
   * `CbzError` (`page-not-found`, `page-too-large`, `corrupt-page`,
   * `unsupported-page`, `closed`). A read already in progress when `close()` is
   * called finishes normally; only reads started afterwards reject `closed`.
   * Stored pages are read with one direct slice of the archive (two if the
   * page's ZIP header is unusually long) and a CRC-32 check; other pages stream
   * through zip.js. Either way the Blob holds the page's bytes in memory, not a
   * view of the archive.
   */
  readPage(page: CbzPage | string): Promise<Blob>;
  /**
   * Lowercase hex SHA-256 of a page's uncompressed bytes, as used by the
   * walkthrough `sha256` field. Accepts a page or its path. Reads the page
   * like `readPage`, so it rejects with the same `CbzError`s (`page-not-found`,
   * `page-too-large`, `corrupt-page`, `unsupported-page`, `closed`); a read in
   * progress when `close()` is called finishes normally.
   */
  hashPage(page: CbzPage | string): Promise<string>;
  /**
   * Read a page's pixel size from its image header, without decoding or
   * extracting the whole page. Stored pages are sliced straight from the
   * archive, a few KiB at a time (4 KiB, then growing ×4); compressed pages
   * stream through zip.js, which reads chunks of about 256 KiB. A stored page
   * larger than `maxPageBytes` resolves `undefined`. Resolves `undefined` for
   * unknown formats or unreadable headers. Rejects like `readPage`
   * (`page-not-found`, `closed`, `corrupt-page`, `unsupported-page`); reads in
   * progress when `close()` is called finish normally.
   */
  readPageSize(page: CbzPage | string): Promise<PageSize | undefined>;
  /**
   * A stable identity for the book's pages: the lowercase hex SHA-256 of a
   * canonical text listing every page in `pages` (never `walkthrough.json` or
   * other files) as `path`, uncompressed size and CRC-32, sorted by path. Read
   * from the central directory only; no page bytes are read. Writing a
   * walkthrough does not change it; renaming, adding or removing a page, or
   * changing a page's bytes does. An entry with no CRC-32 in the directory
   * contributes its size only. Rejects with `closed`.
   */
  fingerprint(): Promise<string>;
  /**
   * True if the archive has a file entry at the root whose name is
   * `walkthrough.json` under ASCII case folding (spec 2.1). Nested names do
   * not count. Safe to call after `close()`.
   */
  hasWalkthrough(): boolean;
  /**
   * Read and parse the root `walkthrough.json` entry, matched case-insensitively.
   * If several root variants exist, the exact `walkthrough.json` is used,
   * otherwise the first in central-directory order. Resolves `undefined` when
   * there is no such entry. Unreadable JSON or invalid content resolves to the
   * format package's failure `ParseResult` rather than throwing. Rejects with a
   * `CbzError` (`page-too-large` if the entry exceeds the page size limit,
   * `corrupt-page`, `unsupported-page`, `closed`); reads in progress when
   * `close()` is called finish normally.
   */
  readWalkthrough(): Promise<ParseResult | undefined>;
  close(): Promise<void>;
}

export const DEFAULT_MAX_PAGE_BYTES = 64 * 1024 * 1024;

/** `readPageSize` gives up if the image header is not found in this many bytes. */
const MAX_HEADER_BYTES = 1024 * 1024;

/**
 * Bytes `readPage` allows for the extra field of a stored page's local header,
 * whose length is only known once it is read. Usually 0 to 36 bytes.
 */
const EXTRA_FIELD_ALLOWANCE = 256;

export interface OpenCbzOptions {
  /**
   * Largest page, in uncompressed bytes, that `readPage` will extract. Checked
   * against the declared size and again while extracting.
   * Defaults to `DEFAULT_MAX_PAGE_BYTES` (64 MiB).
   */
  maxPageBytes?: number;
}

export type CbzErrorCode =
  | "invalid-zip"
  | "page-not-found"
  | "page-too-large"
  | "corrupt-page"
  | "unsupported-page"
  | "closed"
  | "invalid-walkthrough"
  | "write-failed";

export class CbzError extends Error {
  readonly code: CbzErrorCode;

  constructor(code: CbzErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CbzError";
    this.code = code;
  }
}

/**
 * An open CBZ plus what `openWritableCbz` needs to build a new one. Internal:
 * not exported from the package.
 */
export interface CbzArchive {
  cbz: Cbz;
  /** Every entry, in central-directory order. */
  entries: readonly Entry[];
  /** Raw archive comment; zip.js does not copy it into a new archive. */
  comment: Uint8Array;
  maxPageBytes: number;
  isClosed(): boolean;
  /** Extract any file entry's bytes, page or not. Rejects like `readPage`. */
  readEntry(entry: FileEntry): Promise<Uint8Array[]>;
}

/**
 * Open a CBZ for reading and list its pages in reading order. Only the ZIP
 * central directory is read; page data is not touched.
 */
export async function openCbz(
  blob: Blob,
  options: OpenCbzOptions = {},
): Promise<Cbz> {
  return (await openArchive(blob, options)).cbz;
}

export async function openArchive(
  blob: Blob,
  options: OpenCbzOptions = {},
): Promise<CbzArchive> {
  const maxPageBytes = options.maxPageBytes ?? DEFAULT_MAX_PAGE_BYTES;
  if (!Number.isFinite(maxPageBytes) || maxPageBytes < 0) {
    throw new RangeError("maxPageBytes must be a finite number >= 0");
  }
  const source = new TailReader(blob);
  const reader = new ZipReader(source, { useWebWorkers: false });

  let entries: Entry[];
  try {
    entries = await reader.getEntries();
  } catch (cause) {
    await reader.close().catch(() => undefined);
    throw new CbzError("invalid-zip", "Not a valid ZIP/CBZ file", { cause });
  } finally {
    source.release();
  }

  // Page path -> entry. If two entries share a path, the last wins.
  const entriesByPath = new Map<string, Entry>();
  for (const entry of entries) {
    if (entry.directory) continue;
    if (isPagePath(entry.filename)) entriesByPath.set(entry.filename, entry);
  }

  const pages: CbzPage[] = [...entriesByPath.values()]
    .sort((a, b) => comparePagePaths(a.filename, b.filename))
    .map((entry, index) => ({
      path: entry.filename,
      index,
      mimeType: mimeTypeFor(entry.filename),
      uncompressedSize: entry.uncompressedSize,
    }));

  // Root case-variants match (spec 2.1); the exact name wins, else the first.
  const walkthroughEntries = entries.filter(
    (entry) => !entry.directory && isWalkthroughPath(entry.filename),
  );
  const walkthroughEntry =
    walkthroughEntries.find((entry) => entry.filename === WALKTHROUGH_ENTRY) ??
    walkthroughEntries[0];

  let closed = false;

  function lookup(page: CbzPage | string): { path: string; entry: FileEntry } {
    if (closed) throw new CbzError("closed", "CBZ is closed");
    const path = typeof page === "string" ? page : page.path;
    const entry = findPageEntry(path);
    if (!entry) {
      throw new CbzError("page-not-found", `No page at "${path}"`);
    }
    ensureReadable(path, entry);
    return { path, entry };
  }

  /** The file entry for a page path, or undefined (missing or a directory). */
  function findPageEntry(path: string): FileEntry | undefined {
    const entry = entriesByPath.get(path);
    return !entry || entry.directory ? undefined : entry;
  }

  function ensureReadable(path: string, entry: FileEntry): void {
    if (entry.encrypted) {
      throw new CbzError("unsupported-page", `Page "${path}" is encrypted`);
    }
    const method = getSupportedCompressionMethods().find(
      (m) => m.compressionMethod === entry.compressionMethod,
    );
    if (!method || method.decompression === false) {
      throw new CbzError(
        "unsupported-page",
        `Page "${path}" uses unsupported compression method ${entry.compressionMethod}`,
      );
    }
  }

  function readFailure(path: string, cause: unknown): CbzError {
    const message = cause instanceof Error ? cause.message : undefined;
    if (
      message === ERR_ENCRYPTED ||
      message === ERR_UNSUPPORTED_ENCRYPTION ||
      message === ERR_UNSUPPORTED_COMPRESSION
    ) {
      return new CbzError("unsupported-page", `Cannot read page "${path}"`, {
        cause,
      });
    }
    return new CbzError("corrupt-page", `Could not read page "${path}"`, {
      cause,
    });
  }

  async function readPage(page: CbzPage | string): Promise<Blob> {
    const { path, entry } = lookup(page);
    const chunks = await readChunks(path, entry);
    return new Blob(chunks as BlobPart[], { type: mimeTypeFor(path) });
  }

  /** Extract an entry's bytes, enforcing `maxPageBytes` and the CRC. */
  async function readChunks(path: string, entry: FileEntry) {
    const tooLarge = () =>
      new CbzError(
        "page-too-large",
        `Page "${path}" exceeds the ${maxPageBytes} byte limit`,
      );
    if (entry.uncompressedSize > maxPageBytes) throw tooLarge();

    if (
      !entry.encrypted &&
      entry.compressionMethod === 0 &&
      entry.compressedSize === entry.uncompressedSize &&
      entry.signature !== undefined
    ) {
      const fast = await readStoredChunks(path, entry);
      if (fast !== "fallback") return fast;
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    let exceeded = false;
    const controller = new AbortController();
    const writable = new WritableStream<Uint8Array>({
      write(chunk) {
        total += chunk.byteLength;
        if (total > maxPageBytes) {
          exceeded = true;
          controller.abort();
          return;
        }
        chunks.push(chunk);
      },
    });

    try {
      await entry.getData(writable, {
        checkCrc32: true,
        useWebWorkers: false,
        signal: controller.signal,
      });
    } catch (cause) {
      if (exceeded) throw tooLarge();
      throw readFailure(path, cause);
    }
    if (exceeded) throw tooLarge();
    return chunks;
  }

  /**
   * Stored entries: one direct read of the local header and data together,
   * plus our own CRC-32 check, which skips the zip.js stream pipeline. A
   * second read is needed only when the header is longer than allowed for. The
   * bytes stay in memory on purpose (no lazy slice of the archive), so a page
   * survives the file changing on disk. Anything unexpected falls back to
   * streaming; a CRC mismatch does not.
   */
  async function readStoredChunks(
    path: string,
    entry: FileEntry,
  ): Promise<Uint8Array[] | "fallback"> {
    const size = entry.uncompressedSize;
    const located = await locateStoredData(
      blob,
      {
        offset: entry.offset,
        compressionMethod: entry.compressionMethod,
        compressedSize: entry.compressedSize,
        rawBitFlag: entry.rawBitFlag,
        signature: entry.signature,
        uncompressedSize: size,
      },
      entry.rawFilename.length + EXTRA_FIELD_ALLOWANCE + size,
    );
    if (located === undefined) return "fallback";
    let bytes = located.head;
    if (bytes.length < size) {
      try {
        bytes = new Uint8Array(
          await blob
            .slice(located.dataStart, located.dataStart + size)
            .arrayBuffer(),
        );
      } catch {
        return "fallback";
      }
    }
    if (bytes.length !== size) return "fallback";
    if (crc32(bytes) !== (entry.signature ?? 0) >>> 0) {
      throw new CbzError("corrupt-page", `Could not read page "${path}"`, {
        cause: new Error("CRC-32 mismatch"),
      });
    }
    return [bytes];
  }

  async function readEntry(entry: FileEntry): Promise<Uint8Array[]> {
    ensureReadable(entry.filename, entry);
    return readChunks(entry.filename, entry);
  }

  async function readWalkthrough(): Promise<ParseResult | undefined> {
    if (closed) throw new CbzError("closed", "CBZ is closed");
    if (!walkthroughEntry || walkthroughEntry.directory) return undefined;
    const chunks = await readEntry(walkthroughEntry);
    // ignoreBOM keeps a leading BOM so the parser can report it (spec 2.4).
    const bytes = new Uint8Array(
      await new Blob(chunks as BlobPart[]).arrayBuffer(),
    );
    return parseWalkthrough(
      new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes),
    );
  }

  async function fingerprint(): Promise<string> {
    if (closed) throw new CbzError("closed", "CBZ is closed");
    // Same set as `pages`: image entries only, so walkthrough.json is excluded.
    const lines = [...entriesByPath.values()]
      .sort((a, b) => (a.filename < b.filename ? -1 : 1))
      .map((entry) => {
        const crc =
          entry.signature === undefined
            ? "-"
            : entry.signature.toString(16).padStart(8, "0");
        return `${entry.filename}\t${entry.uncompressedSize}\t${crc}`;
      });
    return sha256Hex(new TextEncoder().encode(`cbz-fp-1\n${lines.join("\n")}`));
  }

  async function hashPage(page: CbzPage | string): Promise<string> {
    return sha256Hex(await readPage(page));
  }

  async function readStoredPageSize(
    entry: FileEntry,
  ): Promise<PageSize | undefined | "fallback"> {
    if (entry.uncompressedSize > maxPageBytes) return undefined;
    const cap = Math.min(MAX_HEADER_BYTES, entry.uncompressedSize);
    const located = await locateStoredData(blob, {
      offset: entry.offset,
      compressionMethod: entry.compressionMethod,
      compressedSize: entry.compressedSize,
      rawBitFlag: entry.rawBitFlag,
      signature: entry.signature,
      uncompressedSize: entry.uncompressedSize,
    });
    if (located === undefined) return "fallback";
    const { dataStart, head } = located;
    let buffer = new Uint8Array(Math.max(head.length, 1));
    buffer.set(head);
    let length = head.length;
    let parsed = parseImageSize(buffer.subarray(0, length));
    while (parsed === "need-more" && length < cap) {
      const target = Math.min(cap, Math.max(16 * 1024, length * 4));
      let tail: Uint8Array;
      try {
        tail = new Uint8Array(
          await blob
            .slice(dataStart + length, dataStart + target)
            .arrayBuffer(),
        );
      } catch {
        return "fallback";
      }
      if (tail.length !== target - length) return "fallback";
      if (target > buffer.length) {
        const grown = new Uint8Array(Math.max(target, buffer.length * 2));
        grown.set(buffer.subarray(0, length));
        buffer = grown;
      }
      buffer.set(tail, length);
      length = target;
      parsed = parseImageSize(buffer.subarray(0, length));
    }
    return parsed === "need-more" ? undefined : parsed;
  }

  async function readPageSize(
    page: CbzPage | string,
  ): Promise<PageSize | undefined> {
    const { path, entry } = lookup(page);

    // Fast path for stored pages: zip.js reads entry data in 256 KiB chunks,
    // far more than a header needs, and CW-53 measures every page at load.
    // Slice the archive Blob directly instead. Anything unexpected falls
    // through to the streaming code below, which reports its own errors.
    if (
      !entry.encrypted &&
      entry.compressionMethod === 0 &&
      entry.compressedSize === entry.uncompressedSize
    ) {
      const fast = await readStoredPageSize(entry);
      if (fast !== "fallback") return fast;
    }

    let buffer = new Uint8Array(64 * 1024);
    let length = 0;
    let result: PageSize | undefined;
    let done = false;
    const controller = new AbortController();
    const writable = new WritableStream<Uint8Array>({
      write(chunk) {
        if (done) return;
        if (
          length + chunk.byteLength >
          Math.min(maxPageBytes, MAX_HEADER_BYTES)
        ) {
          done = true;
          controller.abort();
          return;
        }
        if (length + chunk.byteLength > buffer.byteLength) {
          const grown = new Uint8Array(
            Math.max(buffer.byteLength * 2, length + chunk.byteLength),
          );
          grown.set(buffer.subarray(0, length));
          buffer = grown;
        }
        buffer.set(chunk, length);
        length += chunk.byteLength;
        const parsed = parseImageSize(buffer.subarray(0, length));
        if (parsed !== "need-more") {
          result = parsed;
          done = true;
          controller.abort();
        }
      },
    });

    try {
      // No CRC check: stopping early on purpose means it can never complete.
      await entry.getData(writable, {
        checkCrc32: false,
        useWebWorkers: false,
        signal: controller.signal,
      });
    } catch (cause) {
      if (done) return result; // the abort was ours
      throw readFailure(path, cause);
    }
    return result;
  }

  const cbz: Cbz = {
    pages,
    readPage,
    readPageSize,
    hashPage,
    fingerprint,
    hasWalkthrough: () => walkthroughEntry !== undefined,
    readWalkthrough,
    close: () => {
      closed = true;
      return reader.close();
    },
  };
  return {
    cbz,
    entries,
    comment: reader.comment,
    maxPageBytes,
    isClosed: () => closed,
    readEntry,
  };
}
