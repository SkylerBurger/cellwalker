import {
  CbzError,
  openWritableCbz,
  type Cbz,
  type WritableCbz,
  type CbzPage,
  type PageSize,
} from "@panelwalker/cbz";
import {
  parseWalkthrough,
  type Issue,
  type ParseResult,
  type Page,
  type Walkthrough,
} from "@panelwalker/format";
import { createWalkthrough } from "../model/index.js";
import {
  BookLoadError,
  NO_PAGES_MESSAGE,
  NO_READABLE_PAGES_MESSAGE,
  UNUSABLE_REASONS,
  unreadablePagesNotice,
  unusableWalkthroughNotice,
  walkthroughNotices,
} from "./messages.js";

export interface LoadedBook {
  cbz: WritableCbz;
  /** The blob the CBZ was opened from. */
  file: Blob;
  /**
   * True if `file` is a copy that nothing on disk can change. Only such a book
   * may be saved through the save window, which can overwrite the original.
   */
  privateCopy?: boolean;
  /** The name it was opened under; the store's `fileName` follows saves. */
  fileName: string;
  /** Archive pages in reading order. */
  pages: readonly CbzPage[];
  /** Actual pixel sizes by page path. Pages whose size is unknown are absent. */
  sizes: ReadonlyMap<string, PageSize>;
  walkthrough: Walkthrough;
  /**
   * "archive" if `walkthrough` was read from the file. Otherwise it was created:
   * "new" if the file had none, "replaced" if the one it had can't be used.
   */
  walkthroughSource: "archive" | "new" | "replaced";
  /** User-facing notes about what was found while opening. */
  notices: string[];
}

export type DecodeSize = (blob: Blob) => Promise<PageSize>;

export interface LoadBookOptions {
  /** Stops reading page sizes early. The CBZ is closed and the signal's reason thrown. */
  signal?: AbortSignal;
  /** Page sizes read at once. Default 4. */
  concurrency?: number;
  /** Fallback for formats whose header `readPageSize` cannot read. */
  decodeSize?: DecodeSize;
  openCbz?: (blob: Blob) => Promise<WritableCbz>;
}

export const DEFAULT_SIZE_CONCURRENCY = 4;

/** Decodes the image in the browser to get its size. */
export const decodeSizeWithBitmap: DecodeSize = async (blob) => {
  const bitmap = await createImageBitmap(blob);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
};

const isSize = (size: PageSize | undefined): size is PageSize =>
  size !== undefined &&
  Number.isInteger(size.width) &&
  Number.isInteger(size.height) &&
  size.width > 0 &&
  size.height > 0;

interface SizeReport {
  sizes: Map<string, PageSize>;
  /** Paths whose size could not be determined, in reading order. */
  unreadable: string[];
}

async function readSizes(
  cbz: Cbz,
  decodeSize: DecodeSize,
  concurrency: number,
  signal: AbortSignal | undefined,
): Promise<SizeReport> {
  const sizes = new Map<string, PageSize>();
  const failed = new Set<string>();
  let next = 0;

  async function sizeOf(page: CbzPage): Promise<PageSize | undefined> {
    try {
      const fromHeader = await cbz.readPageSize(page);
      if (isSize(fromHeader)) return fromHeader;
      const decoded = await decodeSize(await cbz.readPage(page));
      return isSize(decoded) ? decoded : undefined;
    } catch (error) {
      // A closed archive is not a bad page.
      if (error instanceof CbzError && error.code === "closed") throw error;
      return undefined;
    }
  }

  async function worker(): Promise<void> {
    for (;;) {
      signal?.throwIfAborted();
      const page = cbz.pages[next++];
      if (!page) return;
      const size = await sizeOf(page);
      if (size) sizes.set(page.path, size);
      else failed.add(page.path);
    }
  }

  const count = Math.max(1, Math.min(concurrency, cbz.pages.length));
  await Promise.all(Array.from({ length: count }, worker));
  signal?.throwIfAborted();
  return {
    sizes,
    unreadable: cbz.pages.filter((p) => failed.has(p.path)).map((p) => p.path),
  };
}

type ExistingWalkthrough =
  | { kind: "none" }
  | { kind: "ok"; walkthrough: Walkthrough; notices: string[] }
  | { kind: "unusable"; reason: string };

/** The result of reading walkthrough JSON for a set of book pages. */
export type WalkthroughFromJson =
  | { ok: true; walkthrough: Walkthrough; notices: string[] }
  | { ok: false; reason: string };

/** Only the paths of the pages matter here. */
type PagePath = Pick<CbzPage, "path">;

function interpretParse(
  result: ParseResult,
  pages: readonly PagePath[],
  sizes: ReadonlyMap<string, PageSize>,
): WalkthroughFromJson {
  if (result.ok) {
    return {
      ok: true,
      walkthrough: result.walkthrough,
      notices: existingNotices(result.walkthrough, result.issues, pages, sizes),
    };
  }
  const newer = result.issues.some((i) => i.code === "unsupported_version");
  return {
    ok: false,
    reason: newer ? UNUSABLE_REASONS.newerVersion : UNUSABLE_REASONS.invalid,
  };
}

/**
 * Reads walkthrough JSON text the way opening a book does: a lenient parse,
 * then notices for what was ignored, repeated, missing or resized relative to
 * the book's pages. Used for the file in the CBZ and for an imported file.
 */
export function walkthroughFromJson(
  text: string,
  pages: readonly PagePath[],
  sizes: ReadonlyMap<string, PageSize>,
): WalkthroughFromJson {
  return interpretParse(parseWalkthrough(text), pages, sizes);
}

async function readExisting(
  cbz: Cbz,
  sizes: ReadonlyMap<string, PageSize>,
): Promise<ExistingWalkthrough> {
  let result;
  try {
    result = await cbz.readWalkthrough();
  } catch (error) {
    if (error instanceof CbzError) {
      if (error.code === "page-too-large") {
        return { kind: "unusable", reason: UNUSABLE_REASONS.tooLarge };
      }
      if (error.code === "corrupt-page" || error.code === "unsupported-page") {
        return { kind: "unusable", reason: UNUSABLE_REASONS.unreadable };
      }
    }
    throw error;
  }
  if (!result) return { kind: "none" };
  const read = interpretParse(result, cbz.pages, sizes);
  return read.ok
    ? { kind: "ok", walkthrough: read.walkthrough, notices: read.notices }
    : { kind: "unusable", reason: read.reason };
}

function newWalkthrough(pages: readonly CbzPage[], report: SizeReport) {
  const listed: Page[] = [];
  for (const page of pages) {
    const size = report.sizes.get(page.path);
    if (size) listed.push({ file: page.path, ...size });
  }
  if (listed.length === 0) throw new BookLoadError(NO_READABLE_PAGES_MESSAGE);
  const notices =
    report.unreadable.length > 0
      ? [unreadablePagesNotice(report.unreadable)]
      : [];
  return { walkthrough: createWalkthrough(listed), notices };
}

/**
 * Opens a CBZ for editing: lists the pages, reads their real sizes, and reads
 * or creates the walkthrough. Nothing in the archive is repaired or changed.
 * If loading fails after the CBZ was opened, it is closed again.
 */
export async function loadBook(
  file: Blob,
  fileName: string,
  options: LoadBookOptions = {},
): Promise<LoadedBook> {
  const { signal } = options;
  signal?.throwIfAborted();
  const cbz = await (options.openCbz ?? openWritableCbz)(file);
  try {
    signal?.throwIfAborted();
    const pages = cbz.pages;
    if (pages.length === 0) throw new BookLoadError(NO_PAGES_MESSAGE);

    const report = await readSizes(
      cbz,
      options.decodeSize ?? decodeSizeWithBitmap,
      options.concurrency ?? DEFAULT_SIZE_CONCURRENCY,
      signal,
    );
    const existing = await readExisting(cbz, report.sizes);
    signal?.throwIfAborted();

    let walkthrough: Walkthrough;
    let walkthroughSource: LoadedBook["walkthroughSource"];
    let notices: string[];
    if (existing.kind === "ok") {
      walkthrough = existing.walkthrough;
      walkthroughSource = "archive";
      notices = existing.notices;
    } else {
      const created = newWalkthrough(pages, report);
      walkthrough = created.walkthrough;
      walkthroughSource = existing.kind === "unusable" ? "replaced" : "new";
      notices = [
        ...(existing.kind === "unusable"
          ? [unusableWalkthroughNotice(existing.reason)]
          : []),
        ...created.notices,
      ];
    }
    return {
      cbz,
      file,
      fileName,
      pages,
      sizes: report.sizes,
      walkthrough,
      walkthroughSource,
      notices,
    };
  } catch (error) {
    await cbz.close().catch(() => undefined);
    throw error;
  }
}

/**
 * How many distinct things the parser dropped. One bad cell can raise several
 * issues (one per bad field), so issues are grouped by the dropped item.
 */
function countIgnoredParts(issues: readonly Issue[]): number {
  const parts = new Set<string>();
  for (const { severity, code, path } of issues) {
    if (severity !== "error" || code === "bom") continue;
    const depth =
      code === "cell_skipped"
        ? 4 // views, i, cells, k
        : code === "view_skipped" || code === "page_skipped"
          ? 2 // views, i
          : path.length;
    parts.add(`${code}:${path.slice(0, depth).join(".")}`);
  }
  return parts.size;
}

function existingNotices(
  walkthrough: Walkthrough,
  issues: readonly Issue[],
  pages: readonly PagePath[],
  sizes: ReadonlyMap<string, PageSize>,
): string[] {
  const inArchive = new Set(pages.map((p) => p.path));
  let missingPages = 0;
  let resizedPages = 0;
  for (const page of walkthrough.pages) {
    if (!inArchive.has(page.file)) {
      missingPages++;
      continue;
    }
    const actual = sizes.get(page.file);
    if (
      actual &&
      (actual.width !== page.width || actual.height !== page.height)
    ) {
      resizedPages++;
    }
  }
  return walkthroughNotices({
    // A byte-order mark is harmless and goes away on save.
    invalidParts: countIgnoredParts(issues),
    duplicates: issues.filter(
      (i) => i.code === "duplicate_id" || i.code === "duplicate_file",
    ).length,
    missingPages,
    resizedPages,
  });
}
