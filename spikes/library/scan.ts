// Finds and reads the comics in a folder, one timed phase at a time, so that
// the times show which kind of work is slow.
import { openCbz, type Cbz } from "@cellwalker/cbz";
import { CountedFile } from "./counted-file.ts";

export interface FoundFile {
  /** Path inside the picked folder, with "/" between folders. */
  path: string;
  getFile(): Promise<File>;
}

export interface Failure {
  path: string;
  phase: string;
  message: string;
}

export interface Comic {
  path: string;
  title: string;
  size: number;
  modified: number;
  pages: number;
  walkthrough: boolean;
  fingerprint: string;
  /** A small JPEG of the first page, if it could be read. */
  cover?: Blob;
}

export interface PhaseTime {
  phase: string;
  items: number;
  ms: number;
}

/** How the folder differs from the last visit. */
export interface Changes {
  unchanged: number;
  added: string[];
  changed: string[];
  moved: { from: string; to: string }[];
  /** Gone, or no longer readable. */
  removed: string[];
}

export interface ScanResult {
  comics: Comic[];
  changes?: Changes;
  failures: Failure[];
  phases: PhaseTime[];
  /** Reads sent to the files, for ZIP directories and for covers. */
  reads: { directory: number; cover: number };
}

interface Book {
  cbz: Cbz;
  comic: Comic;
  source: CountedFile;
}

export interface ScanOptions {
  /** How many files are worked on at once. */
  concurrency: number;
  /** Fetch the ZIP directory in one read, and each cover in one read. */
  combineReads: boolean;
  onProgress?(phase: string, done: number, total: number): void;
}

const COVER_WIDTH = 240;
/** Room for a cover's ZIP header and file name, ahead of its bytes. */
const HEADER_ROOM = 4096;
/** Full-size covers held in memory at once, between reading and shrinking. */
const COVER_BATCH = 50;

export const isComicPath = (path: string): boolean => /\.cbz$/i.test(path);

const messageOf = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

/** Lists the comics below a folder handle, from `showDirectoryPicker`. */
export async function listFromHandle(
  root: FileSystemDirectoryHandle,
  failures: Failure[],
): Promise<FoundFile[]> {
  const found: FoundFile[] = [];
  async function walk(folder: FileSystemDirectoryHandle, prefix: string) {
    const subfolders: Promise<void>[] = [];
    try {
      for await (const [name, handle] of folder.entries()) {
        const path = prefix + name;
        if (handle.kind === "directory") {
          const child = handle as FileSystemDirectoryHandle;
          subfolders.push(walk(child, `${path}/`));
        } else if (isComicPath(name)) {
          const file = handle as FileSystemFileHandle;
          found.push({ path, getFile: () => file.getFile() });
        }
      }
    } catch (error) {
      const path = prefix || "/";
      failures.push({ path, phase: "list", message: messageOf(error) });
    }
    await Promise.all(subfolders);
  }
  await walk(root, "");
  return found;
}

/** Lists the comics from an `<input webkitdirectory>`. */
export function listFromInput(files: Iterable<File>): FoundFile[] {
  return Array.from(files)
    .filter((file) => isComicPath(file.name))
    .map((file) => ({
      // Drop the picked folder's own name, to match `listFromHandle`.
      path: file.webkitRelativePath.split("/").slice(1).join("/") || file.name,
      getFile: () => Promise.resolve(file),
    }));
}

/** Runs `work` on every item, `concurrency` at a time. Never rejects. */
async function timePhase<T, R>(
  phase: string,
  items: readonly T[],
  pathOf: (item: T) => string,
  work: (item: T) => Promise<R>,
  result: ScanResult,
  options: ScanOptions,
): Promise<R[]> {
  const output: R[] = [];
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < items.length) {
      const item = items[next++] as T;
      try {
        output.push(await work(item));
      } catch (error) {
        const message = messageOf(error);
        result.failures.push({ path: pathOf(item), phase, message });
      }
      options.onProgress?.(phase, ++done, items.length);
    }
  }
  const start = performance.now();
  await Promise.all(Array.from({ length: options.concurrency }, worker));
  const ms = performance.now() - start;
  // A phase that runs in batches adds up to one time.
  const earlier = result.phases.find((time) => time.phase === phase);
  if (earlier) {
    earlier.items += items.length;
    earlier.ms += ms;
  } else {
    result.phases.push({ phase, items: items.length, ms });
  }
  return output;
}

async function makeThumbnail(page: Blob): Promise<Blob> {
  const image = await createImageBitmap(page);
  try {
    const height = Math.round((image.height / image.width) * COVER_WIDTH);
    const canvas = new OffscreenCanvas(COVER_WIDTH, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No 2D canvas");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, COVER_WIDTH, height);
    return await canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 });
  } finally {
    image.close();
  }
}

/** Works out what happened to each comic since `saved`. */
export function findChanges(
  saved: readonly Comic[],
  comics: readonly Comic[],
): Changes {
  const savedByPath = new Map(saved.map((comic) => [comic.path, comic]));
  const paths = new Set(comics.map(({ path }) => path));
  const missing = saved.filter(({ path }) => !paths.has(path));
  const changes: Changes = {
    unchanged: 0,
    added: [],
    changed: [],
    moved: [],
    removed: [],
  };
  for (const { path, fingerprint, size, modified } of comics) {
    const before = savedByPath.get(path);
    if (before) {
      if (before.size === size && before.modified === modified) {
        changes.unchanged++;
      } else {
        changes.changed.push(path);
      }
      continue;
    }
    // A new path with a missing comic's pages: it moved or was renamed.
    const from = missing.findIndex((old) => old.fingerprint === fingerprint);
    if (from === -1) {
      changes.added.push(path);
    } else {
      changes.moved.push({ from: missing[from]!.path, to: path });
      missing.splice(from, 1);
    }
  }
  changes.removed = missing.map(({ path }) => path);
  return changes;
}

/**
 * Reads the details and covers of listed files, adding to `result`. A file with
 * the path, size and date of a `saved` comic is not read again, and a comic
 * with the same pages as a saved one keeps its cover.
 */
export async function readComics(
  files: readonly FoundFile[],
  saved: readonly Comic[],
  result: ScanResult,
  options: ScanOptions,
): Promise<void> {
  const opened = await timePhase(
    "open file",
    files,
    ({ path }) => path,
    async ({ path, getFile }) => ({ path, file: await getFile() }),
    result,
    options,
  );

  const savedByPath = new Map(saved.map((comic) => [comic.path, comic]));
  const toRead = opened.filter(({ path, file }) => {
    const known = savedByPath.get(path);
    if (known?.size !== file.size || known.modified !== file.lastModified) {
      return true;
    }
    result.comics.push(known);
    return false;
  });

  const books = await timePhase(
    "read ZIP directory",
    toRead,
    ({ path }) => path,
    async ({ path, file }): Promise<Book> => {
      const source = new CountedFile(file, options.combineReads);
      const cbz = await openCbz(source as unknown as Blob).finally(() => {
        result.reads.directory += source.reads;
        source.reads = 0;
        source.release();
      });
      if (cbz.pages.length === 0) {
        await cbz.close();
        throw new Error("No pages");
      }
      const comic: Comic = {
        path,
        title: file.name.replace(/\.cbz$/i, ""),
        size: file.size,
        modified: file.lastModified,
        pages: cbz.pages.length,
        walkthrough: cbz.hasWalkthrough(),
        fingerprint: await cbz.fingerprint(),
      };
      return { cbz, comic, source };
    },
    result,
    options,
  );
  result.comics.push(...books.map(({ comic }) => comic));
  result.changes = findChanges(saved, result.comics);

  const savedCovers = new Map(
    saved.map(({ fingerprint, cover }) => [fingerprint, cover]),
  );
  const uncovered: Book[] = [];
  for (const book of books) {
    book.comic.cover = savedCovers.get(book.comic.fingerprint);
    if (book.comic.cover) await book.cbz.close();
    else uncovered.push(book);
  }
  for (let start = 0; start < uncovered.length; start += COVER_BATCH) {
    await readCovers(uncovered.slice(start, start + COVER_BATCH), result, {
      ...options,
      onProgress: (phase, done) =>
        options.onProgress?.(phase, start + done, uncovered.length),
    });
  }
}

/** Reads and shrinks the covers of one batch of open books, and closes them. */
async function readCovers(
  books: readonly Book[],
  result: ScanResult,
  options: ScanOptions,
): Promise<void> {
  const covers = await timePhase(
    "read cover page",
    books,
    ({ comic }) => comic.path,
    async ({ cbz, comic, source }) => {
      const cover = cbz.pages[0]!;
      source.readAhead = cover.uncompressedSize + HEADER_ROOM;
      try {
        return { comic, page: await cbz.readPage(cover) };
      } finally {
        result.reads.cover += source.reads;
        source.release();
        await cbz.close();
      }
    },
    result,
    options,
  );

  await timePhase(
    "make thumbnail",
    covers,
    ({ comic }) => comic.path,
    async ({ comic, page }) => {
      comic.cover = await makeThumbnail(page);
    },
    result,
    options,
  );
}
