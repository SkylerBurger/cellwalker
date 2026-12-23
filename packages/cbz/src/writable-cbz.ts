import {
  BlobReader,
  BlobWriter,
  Uint8ArrayReader,
  ZipWriter,
} from "@zip.js/zip.js/lib/zip-core-custom.js";
import type { FileEntry } from "@zip.js/zip.js/lib/zip-core-custom.js";
import {
  serializeWalkthrough,
  WritableWalkthroughSchema,
} from "@cellwalker/format";
import type { Walkthrough } from "@cellwalker/format";
import { CbzError, openArchive } from "./cbz.js";
import type { Cbz, OpenCbzOptions } from "./cbz.js";
import { isWalkthroughPath, WALKTHROUGH_ENTRY } from "./constants.js";
import { isPagePath } from "./pages.js";
import { sha256Hex } from "./sha256.js";

// Writing lives apart from cbz.ts so that apps which only read (the viewer)
// do not bundle the ZIP writer. Do not import this module from cbz.ts.

/** An open CBZ that can also build a copy with a new walkthrough. */
export interface WritableCbz extends Cbz {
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
}

export interface WriteWalkthroughOptions {
  /**
   * Recompute the `sha256` of every file the walkthrough lists, overwriting
   * any existing value (see `writeWalkthrough` for when it is left out). When
   * `false`, the walkthrough is written exactly as given. Defaults to `true`.
   */
  fingerprints?: boolean;
}

/** Like `openCbz`, with `writeWalkthrough` added. */
export async function openWritableCbz(
  blob: Blob,
  options: OpenCbzOptions = {},
): Promise<WritableCbz> {
  const { cbz, entries, comment, maxPageBytes, isClosed, readEntry } =
    await openArchive(blob, options);

  // Every file a written CBZ keeps (so not the root walkthrough), by path. If
  // two entries share a path, the last wins.
  const filesByPath = new Map<string, FileEntry>();
  // Every entry (files and directories) with a duplicated name loses to the
  // last one; keyed by local-header offset, which is unique per entry.
  const lastOffsetByName = new Map<string, number>();
  for (const entry of entries) {
    lastOffsetByName.set(entry.filename, entry.offset);
    if (!entry.directory && !isWalkthroughPath(entry.filename)) {
      filesByPath.set(entry.filename, entry);
    }
  }

  async function writeWalkthrough(
    walkthrough: Walkthrough,
    options: WriteWalkthroughOptions = {},
  ): Promise<Blob> {
    if (isClosed()) throw new CbzError("closed", "CBZ is closed");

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
        const sha256 = await hashForWrite(entry);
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
      return await writer.close(comment);
    } catch (cause) {
      throw new CbzError("write-failed", "Could not write the CBZ", { cause });
    }
  }

  /**
   * SHA-256 of a listed file for `writeWalkthrough`, or undefined when it has
   * to be left out: the file is over `maxPageBytes`, or it is not a page and
   * cannot be read. Saving copies entries raw, so neither should fail it. An
   * unreadable page still rejects.
   */
  async function hashForWrite(entry: FileEntry): Promise<string | undefined> {
    if (isClosed()) throw new CbzError("closed", "CBZ is closed");
    // Before reading: too large wins, even if it is also unreadable.
    if (entry.uncompressedSize > maxPageBytes) return undefined;
    try {
      const chunks = await readEntry(entry);
      return await sha256Hex(new Blob(chunks as BlobPart[]));
    } catch (error) {
      if (!(error instanceof CbzError)) throw error;
      if (error.code === "page-too-large" || !isPagePath(entry.filename)) {
        return undefined;
      }
      throw error;
    }
  }

  return { ...cbz, writeWalkthrough };
}
