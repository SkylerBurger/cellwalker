import {
  BlobReader,
  BlobWriter,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipWriter,
} from "@zip.js/zip.js/lib/zip-core-custom.js";
import type { FileEntry } from "@zip.js/zip.js/lib/zip-core-custom.js";
import {
  serializeWalkthrough,
  WritableWalkthroughSchema,
} from "@panelwalker/format";
import type { Walkthrough } from "@panelwalker/format";
import { CbzError, openArchive } from "./cbz.js";
import type { Cbz, OpenCbzOptions } from "./cbz.js";
import {
  comicInfoEntries,
  isComicInfoPath,
  updateComicInfo,
} from "./comic-info.js";
import { isWalkthroughPath, WALKTHROUGH_ENTRY } from "./constants.js";
import { planPageRenames } from "./page-renames.js";
import { isPagePath, isUnlistedImage } from "./pages.js";
import { sha256Hex } from "./sha256.js";

// Writing lives apart from cbz.ts so that apps which only read (the viewer)
// do not bundle the ZIP writer. Do not import this module from cbz.ts.

/** An open CBZ that can also build a copy with a new walkthrough. */
export interface WritableCbz extends Cbz {
  /**
   * Build a new CBZ whose root `walkthrough.json` is `walkthrough`. The source
   * CBZ is not modified. With `options.pageOrder`, pages are renamed so that
   * they sort in that order (see `pageRenames`), and if that changes which
   * pages there are or their order, the page entries and page count in a root
   * `ComicInfo.xml` are updated to match (see `updateComicInfo`); one that
   * can't be read or understood, or that may count images which are not in
   * `pages`, is copied as-is. Every other entry (pages,
   * nested `walkthrough.json`, directories) and the archive comment are copied
   * as-is, without recompression. `options.addedPages` and `options.removedPages` add
   * new pages and leave pages out. If several entries share a filename, only the last
   * copy is kept (as when reading). Every root `walkthrough.json` entry,
   * whatever its case, is dropped and replaced by the single lowercase
   * `walkthrough.json`. The walkthrough is validated first (the schema plus the
   * write-side rules: view pages listed in `pages`, unique page files, unique
   * ids), before any page is read. Unless `options.fingerprints` is `false`,
   * the `sha256` of every file listed in `walkthrough.pages` is recomputed on a
   * copy, including files that are not in `pages` (such as `.bmp`); the
   * argument is never mutated and uses the names in this CBZ, even if pages are
   * renamed: the copy gets the new ones. `sha256` is left out, dropping any existing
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

  /**
   * The names `writeWalkthrough` gives to pages when called with this
   * walkthrough and `pageOrder`: old path to new path, for the pages whose name
   * changes. Empty if the pages are already in that order. The existing names
   * are reused in the new order and each page keeps its own extension, or, if
   * those names would clash or sort wrongly, all pages get plain numbers.
   * Added pages count as pages with the name they were added under. Throws a
   * `RangeError` where `writeWalkthrough` would reject with one. Pass the same
   * options as to `writeWalkthrough`.
   */
  pageRenames(
    walkthrough: Walkthrough,
    pageOrder: readonly string[],
    options?: PageChangeOptions,
  ): ReadonlyMap<string, string>;

  /**
   * The `<Page>` elements of the root `ComicInfo.xml`, as written, by page path.
   * Pages without one are left out. Empty where `writeWalkthrough` would copy
   * the file as-is. Keep the one of a page that is removed, to give it back as
   * `addedPageEntries` if the page returns. Never rejects.
   */
  comicInfoEntries(): Promise<ReadonlyMap<string, string>>;
}

/** The options of a write that decide which pages there are and their names. */
export type PageChangeOptions = Pick<
  WriteWalkthroughOptions,
  "addedPages" | "removedPages" | "reservedNames"
>;

export interface WriteWalkthroughOptions {
  /**
   * Recompute the `sha256` of every file the walkthrough lists, overwriting
   * any existing value (see `writeWalkthrough` for when it is left out). When
   * `false`, the walkthrough is written exactly as given. Defaults to `true`.
   */
  fingerprints?: boolean;
  /**
   * The paths of all pages to save, each once, in reading order: those of this
   * CBZ and `addedPages`, without `removedPages`. Pages are
   * renamed to sort that way, both in the CBZ and in the walkthrough; their
   * data is copied raw. Rejects with a `RangeError` if a page is missing,
   * unknown or repeated. Leave it out to keep every name.
   */
  pageOrder?: readonly string[];
  /**
   * New pages to add, as images by path. `pageOrder` says where they go. Rejects
   * with a `RangeError` without a `pageOrder`, or if a path is not a page path
   * or belongs to a page of this CBZ.
   */
  addedPages?: ReadonlyMap<string, Blob>;
  /**
   * The `<Page>` elements that `addedPages` get in `ComicInfo.xml`, by path, as
   * from `comicInfoEntries`. Their `Image` is updated. Without one, a page gets
   * a plain entry if all other pages have one.
   */
  addedPageEntries?: ReadonlyMap<string, string>;
  /**
   * Pages of this CBZ to leave out of the copy, by path. Their images are lost
   * in it. If the walkthrough lists one, it is kept there as a missing file.
   * Rejects with a `RangeError` without a `pageOrder`, or if a path is not a
   * page of this CBZ.
   */
  removedPages?: Iterable<string>;
  /**
   * More names not to give to a renamed page. Missing files that `walkthrough`
   * lists are always avoided. Names of the CBZ's own pages are ignored.
   */
  reservedNames?: Iterable<string>;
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

  function pageRenames(
    walkthrough: Walkthrough,
    pageOrder: readonly string[],
    {
      addedPages = new Map(),
      removedPages = [],
      reservedNames = [],
    }: PageChangeOptions = {},
  ): ReadonlyMap<string, string> {
    const expected = new Set(cbz.pages.map((page) => page.path));
    for (const path of addedPages.keys()) {
      if (!isPagePath(path) || expected.has(path)) {
        throw new RangeError(`cannot add a page as "${path}"`);
      }
    }
    for (const path of new Set(removedPages)) {
      if (!expected.delete(path)) {
        throw new RangeError(`cannot remove the page "${path}"`);
      }
    }
    for (const path of addedPages.keys()) expected.add(path);
    const listed = new Set(pageOrder);
    if (
      pageOrder.length !== expected.size ||
      listed.size !== pageOrder.length ||
      !pageOrder.every((path) => expected.has(path))
    ) {
      throw new RangeError("pageOrder must list every page exactly once");
    }
    // A listed file that is not in the CBZ keeps its name, so no page may take it.
    const missing = [
      ...walkthrough.pages.map((page) => page.file),
      ...reservedNames,
    ].filter((file) => !listed.has(file));
    return planPageRenames(pageOrder, missing);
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

    const added = options.addedPages ?? new Map<string, Blob>();
    const removed = new Set(options.removedPages);
    if (!options.pageOrder && added.size + removed.size > 0) {
      throw new RangeError("adding or removing pages needs a pageOrder");
    }
    const renames = options.pageOrder
      ? pageRenames(walkthrough, options.pageOrder, {
          addedPages: added,
          removedPages: removed,
          reservedNames: options.reservedNames,
        })
      : new Map<string, string>();

    let output = walkthrough;
    if (options.fingerprints !== false) {
      // Sequential on purpose: hash one page at a time to bound memory.
      const pages: Walkthrough["pages"] = [];
      for (const page of walkthrough.pages) {
        const image = added.get(page.file);
        if (image) {
          pages.push({ ...page, sha256: await sha256Hex(image) });
          continue;
        }
        const entry = removed.has(page.file)
          ? undefined
          : filesByPath.get(page.file);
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
    output = renamePages(output, renames);
    const json = new TextEncoder().encode(serializeWalkthrough(output));
    const comicInfos = options.pageOrder
      ? await updatedComicInfos(options.pageOrder, options.addedPageEntries)
      : new Map<string, Uint8Array>();

    try {
      const writer = new ZipWriter(new BlobWriter("application/zip"), {
        useWebWorkers: false,
      });
      await writer.appendZip(new BlobReader(blob), {
        filter: (entry) =>
          lastOffsetByName.get(entry.filename) === entry.offset &&
          !renames.has(entry.filename) &&
          !removed.has(entry.filename) &&
          !comicInfos.has(entry.filename) &&
          (entry.directory || !isWalkthroughPath(entry.filename)),
        readerOptions: { useWebWorkers: false },
      });
      // `appendZip` can't rename, so these are copied one by one, still raw.
      for (const [from, to] of renames) {
        if (added.has(from)) continue;
        await copyEntryAs(writer, filesByPath.get(from)!, to);
      }
      for (const [path, image] of added) {
        // Stored: images are compressed already.
        await writer.add(renames.get(path) ?? path, new BlobReader(image), {
          level: 0,
          // The CRC and sizes go in the entry's own header. Readers that stream a
          // ZIP (Java's ZipInputStream) reject a stored entry without them.
          dataDescriptor: false,
          useWebWorkers: false,
        });
      }
      for (const [path, xml] of comicInfos) {
        await writer.add(path, new Uint8ArrayReader(xml), {
          useWebWorkers: false,
        });
      }
      await writer.add(WALKTHROUGH_ENTRY, new Uint8ArrayReader(json), {
        useWebWorkers: false,
      });
      return await writer.close(comment);
    } catch (cause) {
      throw new CbzError("write-failed", "Could not write the CBZ", { cause });
    }
  }

  /**
   * The new contents of every root `ComicInfo.xml` that has to change to fit
   * `pageOrder`, by path. One that can't be read or updated is left out, so it
   * is copied as it is: it must never fail a save.
   */
  async function updatedComicInfos(
    pageOrder: readonly string[],
    addedPageEntries?: ReadonlyMap<string, string>,
  ): Promise<Map<string, Uint8Array>> {
    const updated = new Map<string, Uint8Array>();
    const oldOrder = cbz.pages.map((page) => page.path);
    if (
      oldOrder.length === pageOrder.length &&
      oldOrder.every((path, i) => path === pageOrder[i])
    ) {
      return updated;
    }
    await eachComicInfo((path, xml) => {
      const text = updateComicInfo(xml, oldOrder, pageOrder, addedPageEntries);
      if (text !== undefined) updated.set(path, new TextEncoder().encode(text));
    });
    return updated;
  }

  async function readComicInfoEntries(): Promise<ReadonlyMap<string, string>> {
    const found = new Map<string, string>();
    const pages = cbz.pages.map((page) => page.path);
    await eachComicInfo((_, xml) => {
      for (const [page, entry] of comicInfoEntries(xml, pages)) {
        found.set(page, entry);
      }
    });
    return found;
  }

  /**
   * Call `use` with the text of every root `ComicInfo.xml` whose page positions
   * can be trusted. Skips one that can't be read, or for which `use` throws.
   */
  async function eachComicInfo(use: (path: string, xml: string) => void) {
    if ([...filesByPath.keys()].some(isUnlistedImage)) return;
    for (const [path, entry] of filesByPath) {
      if (!isComicInfoPath(path)) continue;
      try {
        const chunks = await readEntry(entry);
        const bytes = await new Blob(chunks as BlobPart[]).arrayBuffer();
        // Strict, and keeping a byte order mark, so that encoding the text
        // again gives the same bytes. Throws for other encodings.
        const decoder = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        });
        use(path, decoder.decode(bytes));
      } catch {
        // Left as it is.
      }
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

  return {
    ...cbz,
    writeWalkthrough,
    pageRenames,
    comicInfoEntries: readComicInfoEntries,
  };
}

/** Copy an entry's stored bytes and metadata under another name. */
async function copyEntryAs(
  writer: ZipWriter<Blob>,
  entry: FileEntry,
  name: string,
): Promise<void> {
  const raw = await entry.getData(new Uint8ArrayWriter(), {
    passThrough: true,
    useWebWorkers: false,
  });
  await writer.add(name, new Uint8ArrayReader(raw), {
    entry,
    passThrough: true,
    useWebWorkers: false,
  });
}

/** The walkthrough with every page file given its new name, if it has one. */
export function renamePages(
  walkthrough: Walkthrough,
  renames: ReadonlyMap<string, string>,
): Walkthrough {
  if (renames.size === 0) return walkthrough;
  const renamed = (file: string) => renames.get(file) ?? file;
  return {
    ...walkthrough,
    pages: walkthrough.pages.map((p) => ({ ...p, file: renamed(p.file) })),
    views: walkthrough.views.map((v) => ({
      ...v,
      pages: v.pages.map(renamed),
    })),
  };
}
