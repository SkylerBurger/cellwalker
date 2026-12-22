import {
  BlobReader,
  BlobWriter,
  ERR_ENCRYPTED,
  ERR_UNSUPPORTED_COMPRESSION,
  ERR_UNSUPPORTED_ENCRYPTION,
  getSupportedCompressionMethods,
  Uint8ArrayReader,
  ZipReader,
  ZipWriter,
  // The core entry without the wasm/worker codec fallback: deflate uses the
  // browser's native (De)CompressionStream. Keeps the viewer bundle small.
} from "@zip.js/zip.js/lib/zip-core-custom.js";
import type { Entry, FileEntry } from "@zip.js/zip.js/lib/zip-core-custom.js";
import {
  parseWalkthrough,
  serializeWalkthrough,
  WritableWalkthroughSchema,
} from "@cellwalker/format";
import type { ParseResult, Walkthrough } from "@cellwalker/format";
import { isWalkthroughPath, WALKTHROUGH_ENTRY } from "./constants.js";
import { sha256Hex } from "./sha256.js";
import { parseImageSize } from "./image-size.js";
import { crc32 } from "./crc32.js";
import { locateStoredData } from "./stored.js";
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

export interface Cbz {
  readonly pages: readonly CbzPage[];
  /**
   * Read one page's bytes. Accepts a page or its path. Rejects with a
   * `CbzError` (`page-not-found`, `page-too-large`, `corrupt-page`,
   * `unsupported-page`, `closed`). A read already in progress when `close()` is
   * called finishes normally; only reads started afterwards reject `closed`.
   * Stored pages are read with one direct slice of the archive and a CRC-32
   * check; other pages stream through zip.js. Either way the Blob holds the
   * page's bytes in memory, not a view of the archive.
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
  /**
   * Build a new CBZ whose root `walkthrough.json` is `walkthrough`. The source
   * CBZ is not modified. Every other entry (pages, `ComicInfo.xml`, nested
   * `walkthrough.json`, directories) and the archive comment are copied as-is,
   * without recompression. If several entries share a filename, only the last
   * copy is kept (as when reading). Every root `walkthrough.json` entry,
   * whatever its case, is dropped and replaced by the single lowercase
   * `walkthrough.json`. The walkthrough is validated first (the schema plus the
   * write-side rules: view pages listed in `pages`, unique page files, unique
   * ids), before any page is read. Unless `options.fingerprints` is `false`,
   * the `sha256` of every file listed in `walkthrough.pages` is recomputed on a
   * copy, including files that are not in `pages` (such as `.bmp`); the
   * argument is never mutated. `sha256` is left out, dropping any existing
   * value, for a file larger than `maxPageBytes` and for a non-page file that
   * cannot be read. A listed file that is not in the CBZ, or is the root
   * `walkthrough.json`, is kept as it is. Rejects with a `CbzError`: `closed`,
   * `invalid-walkthrough` (nothing is read or written), `unsupported-page` or
   * `corrupt-page` for a page that cannot be read, or `write-failed` if
   * building the archive fails. Hashing reads through the open reader, so
   * `close()` during a write makes later page reads reject `closed`; calling
   * `close()` while a write is in progress is not supported.
   */
  writeWalkthrough(
    walkthrough: Walkthrough,
    options?: WriteWalkthroughOptions,
  ): Promise<Blob>;
  close(): Promise<void>;
}

export interface WriteWalkthroughOptions {
  /**
   * Recompute the `sha256` of every file the walkthrough lists, overwriting
   * any existing value (see `writeWalkthrough` for when it is left out). When
   * `false`, the walkthrough is written exactly as given. Defaults to `true`.
   */
  fingerprints?: boolean;
}

export const DEFAULT_MAX_PAGE_BYTES = 64 * 1024 * 1024;

/** `readPageSize` gives up if the image header is not found in this many bytes. */
const MAX_HEADER_BYTES = 1024 * 1024;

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
 * Open a CBZ and list its pages in reading order. Only the ZIP central
 * directory is read; page data is not touched.
 */
export async function openCbz(
  blob: Blob,
  options: OpenCbzOptions = {},
): Promise<Cbz> {
  const maxPageBytes = options.maxPageBytes ?? DEFAULT_MAX_PAGE_BYTES;
  if (!Number.isFinite(maxPageBytes) || maxPageBytes < 0) {
    throw new RangeError("maxPageBytes must be a finite number >= 0");
  }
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

  // Path -> entry lookups. If two entries share a path, the last wins.
  // `entriesByPath` holds pages only; `filesByPath` holds every file a written
  // CBZ keeps (so not the root walkthrough) and is only for `writeWalkthrough`.
  const entriesByPath = new Map<string, Entry>();
  const filesByPath = new Map<string, FileEntry>();
  for (const entry of entries) {
    if (entry.directory) continue;
    if (!isWalkthroughPath(entry.filename)) {
      filesByPath.set(entry.filename, entry);
    }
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

  // Every entry (files and directories) with a duplicated name loses to the
  // last one; keyed by local-header offset, which is unique per entry.
  const lastOffsetByName = new Map<string, number>();
  for (const entry of entries)
    lastOffsetByName.set(entry.filename, entry.offset);

  // Root case-variants match (spec 2.1); the exact name wins, else the first.
  const walkthroughEntries = entries.filter(
    (entry) => !entry.directory && isWalkthroughPath(entry.filename),
  );
  const walkthroughEntry =
    walkthroughEntries.find((entry) => entry.filename === WALKTHROUGH_ENTRY) ??
    walkthroughEntries[0];

  // Raw archive comment, copied into written CBZs (zip.js does not copy it).
  const archiveComment = reader.comment;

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
   * Stored entries: one direct read of the data range plus our own CRC-32
   * check, which skips the zip.js stream pipeline. The bytes stay in memory
   * on purpose (no lazy slice of the archive), so a page survives the file
   * changing on disk. Anything unexpected falls back to streaming; a CRC
   * mismatch does not.
   */
  async function readStoredChunks(
    path: string,
    entry: FileEntry,
  ): Promise<Uint8Array[] | "fallback"> {
    const located = await locateStoredData(
      blob,
      {
        offset: entry.offset,
        compressionMethod: entry.compressionMethod,
        compressedSize: entry.compressedSize,
        rawBitFlag: entry.rawBitFlag,
        signature: entry.signature,
        uncompressedSize: entry.uncompressedSize,
      },
      0,
    );
    if (located === undefined) return "fallback";
    const size = entry.uncompressedSize;
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(
        await blob
          .slice(located.dataStart, located.dataStart + size)
          .arrayBuffer(),
      );
    } catch {
      return "fallback";
    }
    if (bytes.length !== size) return "fallback";
    if (crc32(bytes) !== (entry.signature ?? 0) >>> 0) {
      throw new CbzError("corrupt-page", `Could not read page "${path}"`, {
        cause: new Error("CRC-32 mismatch"),
      });
    }
    return [bytes];
  }

  async function readWalkthrough(): Promise<ParseResult | undefined> {
    if (closed) throw new CbzError("closed", "CBZ is closed");
    if (!walkthroughEntry || walkthroughEntry.directory) return undefined;
    const name = walkthroughEntry.filename;
    ensureReadable(name, walkthroughEntry);
    const chunks = await readChunks(name, walkthroughEntry);
    // ignoreBOM keeps a leading BOM so the parser can report it (spec 2.4).
    const bytes = new Uint8Array(
      await new Blob(chunks as BlobPart[]).arrayBuffer(),
    );
    return parseWalkthrough(
      new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes),
    );
  }

  async function writeWalkthrough(
    walkthrough: Walkthrough,
    options: WriteWalkthroughOptions = {},
  ): Promise<Blob> {
    if (closed) throw new CbzError("closed", "CBZ is closed");

    // Validate before reading (hashing) any page.
    const checked = WritableWalkthroughSchema.safeParse(walkthrough);
    if (!checked.success) {
      const details = checked.error.issues
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("; ");
      throw new CbzError(
        "invalid-walkthrough",
        `Cannot write an invalid walkthrough: ${details}`,
        { cause: checked.error },
      );
    }

    let output = walkthrough;
    if (options.fingerprints !== false) {
      // Sequential on purpose: hash one page at a time to bound memory.
      const pages: Walkthrough["pages"] = [];
      for (const page of walkthrough.pages) {
        const entry = filesByPath.get(page.file);
        if (!entry) {
          // Not in the CBZ (or the walkthrough itself): kept as it is.
          pages.push(page);
          continue;
        }
        const copy = { ...page };
        const sha256 = await hashForWrite(page.file, entry);
        if (sha256 === undefined) delete copy.sha256;
        else copy.sha256 = sha256;
        pages.push(copy);
      }
      output = { ...walkthrough, pages };
    }
    const json = new TextEncoder().encode(serializeWalkthrough(output));

    try {
      const writer = new ZipWriter(new BlobWriter("application/zip"), {
        useWebWorkers: false,
      });
      await writer.appendZip(new BlobReader(blob), {
        filter: (entry) =>
          lastOffsetByName.get(entry.filename) === entry.offset &&
          (entry.directory || !isWalkthroughPath(entry.filename)),
        readerOptions: { useWebWorkers: false },
      });
      await writer.add(WALKTHROUGH_ENTRY, new Uint8ArrayReader(json), {
        useWebWorkers: false,
      });
      return await writer.close(archiveComment);
    } catch (cause) {
      throw new CbzError("write-failed", "Could not write the CBZ", { cause });
    }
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

  /**
   * SHA-256 of a listed file for `writeWalkthrough`, or undefined when it has
   * to be left out: the file is over `maxPageBytes`, or it is not a page and
   * cannot be read. Saving copies entries raw, so neither should fail it. An
   * unreadable page still rejects.
   */
  async function hashForWrite(
    path: string,
    entry: FileEntry,
  ): Promise<string | undefined> {
    if (closed) throw new CbzError("closed", "CBZ is closed");
    // Before ensureReadable: too large wins, even if it is also unreadable.
    if (entry.uncompressedSize > maxPageBytes) return undefined;
    try {
      ensureReadable(path, entry);
      const chunks = await readChunks(path, entry);
      return await sha256Hex(new Blob(chunks as BlobPart[]));
    } catch (error) {
      if (!(error instanceof CbzError)) throw error;
      if (error.code === "page-too-large" || !isPagePath(path)) {
        return undefined;
      }
      throw error;
    }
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

  return {
    pages,
    readPage,
    readPageSize,
    hashPage,
    fingerprint,
    hasWalkthrough: () => walkthroughEntry !== undefined,
    readWalkthrough,
    writeWalkthrough,
    close: () => {
      closed = true;
      return reader.close();
    },
  };
}
