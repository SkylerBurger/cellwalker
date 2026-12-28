// Finds and reads the comics in a folder, one timed phase at a time, so that
// the times show which kind of work is slow.
import { openCbz, type Cbz } from "@cellwalker/cbz";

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

export interface ScanResult {
  comics: Comic[];
  failures: Failure[];
  phases: PhaseTime[];
}

export interface ScanOptions {
  /** How many files are worked on at once. */
  concurrency: number;
  onProgress?(phase: string, done: number, total: number): void;
}

const COVER_WIDTH = 240;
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

/** Reads the details and covers of listed files, adding to `result`. */
export async function readComics(
  files: readonly FoundFile[],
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

  const books = await timePhase(
    "read ZIP directory",
    opened,
    ({ path }) => path,
    async ({ path, file }): Promise<{ cbz: Cbz; comic: Comic }> => {
      const cbz = await openCbz(file);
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
      return { cbz, comic };
    },
    result,
    options,
  );
  result.comics.push(...books.map(({ comic }) => comic));

  for (let start = 0; start < books.length; start += COVER_BATCH) {
    await readCovers(books.slice(start, start + COVER_BATCH), result, {
      ...options,
      onProgress: (phase, done) =>
        options.onProgress?.(phase, start + done, books.length),
    });
  }
}

/** Reads and shrinks the covers of one batch of open books, and closes them. */
async function readCovers(
  books: readonly { cbz: Cbz; comic: Comic }[],
  result: ScanResult,
  options: ScanOptions,
): Promise<void> {
  const covers = await timePhase(
    "read cover page",
    books,
    ({ comic }) => comic.path,
    async ({ cbz, comic }) => {
      try {
        return { comic, page: await cbz.readPage(cbz.pages[0]!) };
      } finally {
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
