import {
  CbzError,
  renamePages,
  type PageSize,
  type WritableCbz,
} from "@panelwalker/cbz";
import {
  serializeWalkthrough,
  type PolygonShape,
  type Shape,
  type Walkthrough,
} from "@panelwalker/format";
import { createStore, type StoreApi } from "zustand/vanilla";
import { createAutosave, type Autosave } from "../autosave/autosave.js";
import type { Draft, DraftStore } from "../autosave/draft-store.js";
import { downloadBlob } from "../book/download.js";
import { walkthroughFromJson, type LoadedBook } from "../book/load-book.js";
import { describeLoadError } from "../book/messages.js";
import { extraPageImage } from "../book/page-source.js";
import { countChangedPages, withPageHashes } from "../book/page-hashes.js";
import { reopenSaved } from "../book/reopen-saved.js";
import {
  CBZ_FILE_TYPE,
  JSON_FILE_TYPE,
  type PickSaveResult,
  type SaveFileType,
  type SaveTarget,
} from "../book/save-file.js";
import {
  carryViewIdentity,
  draftDeletedPages,
  ensureCellIds,
  importedPageOrder,
  isPageOrderOf,
  mergeDeletedPages,
  repairDuplicates,
  samePageOrder,
  viewIdentity,
  type BlankPage,
  type DeletedPage,
  type EditResult,
  type ExtraPages,
} from "../model/index.js";

export interface Notice {
  id: number;
  text: string;
}

export type Tool = "select" | "box" | "polygon";

export type EditorStatus = "empty" | "loading" | "ready";

/** The most undo steps kept; the oldest is dropped beyond this. */
export const HISTORY_LIMIT = 100;

/** A restorable point: the document and the selection that went with it. */
export interface Snapshot {
  walkthrough: Walkthrough;
  pageOrder: readonly string[] | null;
  selectedView: number;
  selectedCell: number | null;
}

/**
 * One edit, seen from both sides: undo returns to `before`, redo to `after`,
 * so each lands on the change itself.
 */
export interface HistoryEntry {
  before: Snapshot;
  after: Snapshot;
  /**
   * Set while later edits with the same key may merge into this entry (see
   * `ApplyEditOptions.coalesce`). Dropped when the entry is undone or redone.
   */
  coalesce?: string;
}

export interface EditorState {
  /** "loading" can also show while a book is still open (a replacement is loading). */
  status: EditorStatus;
  error: string | null;
  book: LoadedBook | null;
  /**
   * The open file's name: the one it was opened under, then the one it was last
   * saved under. Kept apart from `book`, whose identity marks one open comic
   * (a new `book` resets the canvas, thumbnails and preview).
   */
  fileName: string | null;
  walkthrough: Walkthrough | null;
  /**
   * The paths of the book's pages in the order the author put them, or null
   * while that is the archive's own order. Read it with `pageOrderOf`.
   */
  pageOrder: readonly string[] | null;
  /**
   * Every blank page inserted since the book was opened (or restored with a
   * draft), by path, whether undone or not. Only these pages and `deletedPages`
   * may be missing from the page order, or in it without being in the archive,
   * so no other page of the comic can get lost. Never shrinks while the book is
   * open.
   */
  blankPages: ReadonlyMap<string, BlankPage>;
  /**
   * Every page of the comic deleted since the book was opened (or restored with
   * a draft), by path, whether undone or not. A save that leaves one out puts
   * its image here, so the archive or this always has it and undo can bring it
   * back. If the image is damaged, the page goes from here and from the undo
   * history instead.
   */
  deletedPages: ReadonlyMap<string, DeletedPage>;
  /**
   * True while the pages panel shows the page controls: reorder, insert and
   * delete, and add to or leave out of the walkthrough. Off when a book is opened.
   */
  editingPages: boolean;
  selectedView: number;
  /** True once an edit changed the walkthrough or the page order since the book was opened. */
  edited: boolean;
  /** True while Save is building the CBZ, asking where to put it or writing it. */
  saving: boolean;
  /**
   * How many files are being written through the save window, for any book.
   * Leaving the page now could leave one of them empty.
   */
  writingFiles: number;
  notices: Notice[];
  /** A brief message that goes away by itself, or null. */
  toast: Notice | null;
  /** The active canvas tool. Kept when a book is opened. */
  tool: Tool;
  /** Index into the selected view's cells, or null when no cell is selected. */
  selectedCell: number | null;
  /**
   * The selected vertex of the selected cell's polygon, with the shape it was
   * chosen on. It counts only while the cell still has that very shape, so read
   * it with `selectedVertexIndex`.
   */
  selectedVertex: { shape: Shape; index: number } | null;
  /** The open book's page fingerprint, once known; null until then. */
  fingerprint: string | null;
  /**
   * Unsaved work found for the open book and not yet restored or discarded.
   * Autosave is paused while it is set.
   */
  pendingDraft: Draft | null;
  /** Undo stack, oldest first. Emptied when a document is opened or replaced. */
  past: HistoryEntry[];
  /** Redo stack, next redo last. Cleared by any new edit. */
  future: HistoryEntry[];
  /** True while the preview overlay is open. Reset when a document is replaced. */
  previewOpen: boolean;
  /** True while the thumbnail grid is open. Reset by another document, not by a save. */
  gridOpen: boolean;
  /** True while the shortcut help dialog is open. */
  helpOpen: boolean;
}

/** True when `undo` would do something (a book is open and `past` is not empty). */
export const selectCanUndo = (s: Pick<EditorState, "past">) =>
  s.past.length > 0;
/** True when `redo` would do something. */
export const selectCanRedo = (s: Pick<EditorState, "future">) =>
  s.future.length > 0;

type OnScreen = Pick<EditorState, "walkthrough" | "selectedView">;

/** Whether going to `point` shows the view that is selected now. */
function staysOnView(state: OnScreen, point: Snapshot | undefined): boolean {
  if (!point) return false;
  const { views } = point.walkthrough;
  const view = views[clampIndex(point.selectedView, views.length)];
  const current = state.walkthrough?.views[state.selectedView];
  return view !== undefined && viewIdentity(view) === viewIdentity(current);
}

/**
 * True when `undo` would stay on the selected view, with the same pages, so a
 * polygon being drawn there survives it.
 */
export const selectUndoStaysOnView = (
  s: OnScreen & Pick<EditorState, "past">,
) => staysOnView(s, s.past[s.past.length - 1]?.before);
/** The same for `redo`. */
export const selectRedoStaysOnView = (
  s: OnScreen & Pick<EditorState, "future">,
) => staysOnView(s, s.future[s.future.length - 1]?.after);

/** The paths of the book's pages in their current order (a new array if unchanged). */
export const pageOrderOf = (
  s: Pick<EditorState, "book" | "pageOrder">,
): readonly string[] => s.pageOrder ?? s.book?.pages.map((p) => p.path) ?? [];

const NO_BLANK_PAGES: ReadonlyMap<string, BlankPage> = new Map();
const NO_DELETED_PAGES: ReadonlyMap<string, DeletedPage> = new Map();

/** The known page sizes by path, inserted and deleted pages included. */
export function pageSizesOf({
  book,
  blankPages,
  deletedPages,
}: Pick<EditorState, "book" | "blankPages" | "deletedPages">): ReadonlyMap<
  string,
  PageSize
> {
  if (book && blankPages.size + deletedPages.size === 0) return book.sizes;
  const sizes = new Map<string, PageSize>();
  for (const [path, { size }] of deletedPages) {
    if (size) sizes.set(path, size);
  }
  for (const [path, { width, height }] of blankPages) {
    sizes.set(path, { width, height });
  }
  for (const [path, size] of book?.sizes ?? []) sizes.set(path, size);
  return sizes;
}

/** `order` as stored, where only the extra pages may come and go: null if it is the archive's own or not of this book. */
function storedPageOrder(
  book: LoadedBook,
  order: readonly string[] | null | undefined,
  { blankPages, deletedPages }: Partial<ExtraPages>,
): readonly string[] | null {
  if (!order) return null;
  const optional = {
    has: (file: string) =>
      (blankPages?.has(file) || deletedPages?.has(file)) ?? false,
  };
  const archive = book.pages.map((p) => p.path);
  return isPageOrderOf(order, archive, optional) &&
    !samePageOrder(order, archive)
    ? order
    : null;
}

/** The draft fields for the extra pages of a book whose page order is `order`. */
function draftExtras(
  book: LoadedBook,
  order: readonly string[] | null,
  { blankPages, deletedPages }: ExtraPages,
): Pick<Draft, "blankPages" | "deletedPages"> {
  const archive = book.pages.map((p) => p.path);
  const deleted = draftDeletedPages(deletedPages, archive, order ?? archive);
  return {
    ...(blankPages.size > 0 && { blankPages }),
    ...(deleted.size > 0 && { deletedPages: deleted }),
  };
}

/** True when the open book can be saved through the system's save window. */
export const selectCanSaveAs = (s: Pick<EditorState, "book">) =>
  s.book?.privateCopy === true;

export interface EditorActions {
  /** Opens a book. The latest call wins: older, unfinished ones are discarded. */
  open(file: File): Promise<void>;
  /**
   * Applies an edit's walkthrough. The selection stays on the same index
   * (clamped) unless `select` names the view to select afterwards, which an
   * edit that inserts views before the selected one should do. The cell
   * selection is cleared unless `selectCell` names a cell of the selected view
   * afterwards (an invalid one also clears it); cell edits pass it to keep or
   * set a selection. Does nothing while a book is loading.
   */
  applyEdit(result: EditResult, options?: ApplyEditOptions): void;
  /**
   * Steps back one applied edit, restoring its document and selection (which
   * may jump to another view). Does nothing with no history or while loading.
   */
  undo(): void;
  /** Re-applies the edit last undone. Same guards as `undo`. */
  redo(): void;
  /** Selects a view; the cell selection is cleared if the view changes. */
  selectView(index: number): void;
  setTool(tool: Tool): void;
  /** Shows or hides the page controls. Changes made with them stay. */
  setEditingPages(on: boolean): void;
  /** Opens the preview. Does nothing without a book or without views. */
  openPreview(): void;
  closePreview(): void;
  /** Opens the thumbnail grid. Does nothing without a book or without views. */
  openGrid(): void;
  closeGrid(): void;
  openHelp(): void;
  closeHelp(): void;
  /** Selects a cell of the selected view; anything else clears the selection. */
  selectCell(index: number | null): void;
  /** Selects a vertex of the selected polygon; null or a bad index clears it. */
  selectVertex(index: number | null): void;
  /**
   * Writes the walkthrough into the CBZ. The first save of a book asks where to
   * put it with the system's save window; later ones write to that file. A book
   * that can't use the window (see `selectCanSaveAs`) is downloaded instead.
   * Once the file is written, clears `edited` if nothing changed meanwhile. If
   * the pages changed (order, blank pages), the saved copy takes the place of the open book, with undo history and drafts carried over.
   * Cancelling the window changes nothing; failures go to the error state. Does
   * nothing without a book or while already saving.
   */
  save(): Promise<void>;
  /** Like `save`, but always asks where to put the file. */
  saveAs(): Promise<void>;
  /**
   * Saves the walkthrough on its own as `walkthrough.json`, asking where each
   * time, or downloads it for a book that can't use the save window. The pages'
   * hashes are included, so an import can tell if the pages changed. Does not
   * change `edited`, since the CBZ is still unsaved. Failures go to the error
   * state.
   */
  exportJson(): Promise<void>;
  /**
   * Replaces the walkthrough with the one in `text`, read like an opened
   * book's (lenient parse, repairs, notices). Marks the book edited and resets
   * the selection. The page order stays, since it belongs to the comic, not to
   * the walkthrough, except for blank pages (see `importedPageOrder`). If the text cannot be used, the current walkthrough stays
   * and an error is shown. If page hashes in it don't match the book's pages, a
   * notice follows once they are compared. Does not ask first; the caller should if `edited`.
   */
  importJson(text: string): void;
  /** Replaces the working copy with `pendingDraft` and marks it edited. */
  restoreDraft(): void;
  /** Deletes the stored draft and clears `pendingDraft`. */
  discardDraft(): void;
  /** Writes a pending autosave now instead of after the debounce. */
  flushDraft(): void;
  dismissNotice(id: number): void;
  dismissError(): void;
  /** Shows an error that did not come from opening a book. */
  showError(message: string): void;
  /** Shows a brief message, replacing the one before it. */
  showToast(message: string): void;
  /** Hides that toast, unless a newer one has replaced it. */
  dismissToast(id: number): void;
}

export interface ApplyEditOptions {
  /** Index in the edited walkthrough's views. */
  select?: number;
  /** The page order that goes with the edit. Left out, it does not change. */
  pageOrder?: readonly string[];
  /** The blank page that the edit inserts, which `pageOrder` then lists. */
  blankPage?: BlankPage & { file: string };
  /** The page that the edit deletes, which `pageOrder` then leaves out. */
  deletedPage?: string;
  /** Cell index to select in the edited walkthrough's selected view. */
  selectCell?: number | null;
  /** The vertex to select in that cell's polygon after the edit. */
  selectVertex?: number;
  /**
   * Merges a run of rapid edits into one undo step: when the previous applied
   * edit has the same key and nothing was undone since, its entry is extended
   * instead of a new one added. For controls that fire on every input event.
   */
  coalesce?: string;
}

export type EditorStore = StoreApi<EditorState & EditorActions>;

/** The system's save window (see `save-file.ts`). */
export interface SaveWindow {
  pick(suggestedName: string, type: SaveFileType): Promise<PickSaveResult>;
  write(target: SaveTarget, blob: Blob): Promise<void>;
}

export interface EditorDeps {
  loadBook(file: File, signal: AbortSignal): Promise<LoadedBook>;
  /** Opens the saved copy after a save that changed the pages. */
  openCbz?(blob: Blob): Promise<WritableCbz>;
  /** Used for books read from a private copy. Without it, saves download. */
  saveWindow?: SaveWindow;
  /** Hands the saved file to the user. Default: a browser download. */
  download?(blob: Blob, fileName: string): void;
  /** Where drafts are autosaved. Without it, autosave is off. */
  drafts?: DraftStore | Promise<DraftStore>;
  /** Clock for draft timestamps. Default `Date.now`. */
  now?(): number;
  /** Quiet time before a change is autosaved. Default 1000 ms. */
  autosaveDelayMs?: number;
}

/** A CBZ ready to be written. */
interface BuiltCbz {
  blob: Blob;
  /** The new names of its pages, by old name. */
  renames: ReadonlyMap<string, string>;
  /** The old names of its pages, in order, if they are not those of the book. */
  changedPages: readonly string[] | null;
}

const clampIndex = (index: number, count: number) =>
  Math.max(0, Math.min(Math.trunc(index) || 0, count - 1));

/** The index if it names a cell of the given view, else null. */
function validCell(
  walkthrough: Walkthrough | null,
  view: number,
  index: number | null | undefined,
): number | null {
  if (index == null || !Number.isInteger(index)) return null;
  const cells = walkthrough?.views[view]?.cells;
  return cells && index >= 0 && index < cells.length ? index : null;
}

/** The selected cell's shape, if it is a polygon with a vertex `index`. */
function vertexOf(
  s: Pick<EditorState, "walkthrough" | "selectedView" | "selectedCell">,
  index: number | null | undefined,
): EditorState["selectedVertex"] {
  if (index == null || s.selectedCell === null) return null;
  const shape =
    s.walkthrough?.views[s.selectedView]?.cells[s.selectedCell]?.shape;
  if (shape?.type !== "polygon") return null;
  return (shape as PolygonShape).points[index] ? { shape, index } : null;
}

/** The index of the selected vertex in the selected cell, or null. */
export function selectedVertexIndex(s: EditorState): number | null {
  const chosen = s.selectedVertex;
  return chosen && vertexOf(s, chosen.index)?.shape === chosen.shape
    ? chosen.index
    : null;
}

/** The current document and selection (null without a document). */
function snapshot(
  s: Pick<
    EditorState,
    "walkthrough" | "pageOrder" | "selectedView" | "selectedCell"
  >,
): Snapshot | null {
  return s.walkthrough
    ? {
        walkthrough: s.walkthrough,
        pageOrder: s.pageOrder,
        selectedView: s.selectedView,
        selectedCell: s.selectedCell,
      }
    : null;
}

/** State fields for returning to a snapshot; the view and cell are re-checked. */
function restore(point: Snapshot) {
  const selectedView = clampIndex(
    point.selectedView,
    point.walkthrough.views.length,
  );
  return {
    walkthrough: point.walkthrough,
    pageOrder: point.pageOrder,
    edited: true,
    selectedView,
    selectedCell: validCell(
      point.walkthrough,
      selectedView,
      point.selectedCell,
    ),
    selectedVertex: null,
  };
}

function describeSaveError(error: unknown): string {
  if (error instanceof CbzError && error.code === "invalid-walkthrough") {
    return "The walkthrough is not valid, so it could not be saved.";
  }
  return "The file could not be saved. Try again.";
}

/** For a failed write, when the file may have been emptied by the save window. */
function describeWriteError(name: string, canRetry: boolean): string {
  const problem = `"${name}" could not be written completely and may now be empty.`;
  return canRetry
    ? `${problem} Your comic is still open here, so keep this tab open and save again.`
    : problem;
}

const SAVE_NEEDS_CLICK =
  "Your comic is ready to save. Click Save again to choose where to put it.";

const changedPagesNotice = (count: number) =>
  `${count === 1 ? "1 page is" : `${count} pages are`} not the same as when this walkthrough was exported. If pages were reordered since then, its cells can be on the wrong pages.`;

const lostPageNotice = (file: string) =>
  `The image of “${file}” could not be read, so deleting that page can’t be undone.`;

/** Reading the page fails every time, so there is no use in trying again. */
const isUnreadablePage = (error: unknown) =>
  error instanceof CbzError &&
  ["corrupt-page", "unsupported-page", "page-too-large"].includes(error.code);

/** The chosen file was moved or deleted, or access to it was taken away. */
const isTargetLost = (error: unknown) =>
  error instanceof Error &&
  (error.name === "NotFoundError" || error.name === "NotAllowedError");

function describeImportError(reason: string): string {
  return `That file can't be imported (${reason}).`;
}

export function createEditorStore(deps: EditorDeps): EditorStore {
  let latest = 0;
  let inFlight: AbortController | undefined;
  let nextNoticeId = 1;
  const autosave: Autosave | undefined = deps.drafts
    ? createAutosave({ drafts: deps.drafts, delayMs: deps.autosaveDelayMs })
    : undefined;
  const now = deps.now ?? Date.now;
  /** Files picked in the save window that no write has completed yet. */
  const incomplete = new WeakSet<SaveTarget>();
  /** A warning about a damaged file, until it is dismissed or made good. */
  let damage: string | undefined;
  /** The book whose "autosave is unavailable" notice was already shown. */
  let noticedBook: LoadedBook | null = null;
  /** The Save in progress, if any, and the book it writes. */
  let activeSave: { book: LoadedBook; done: Promise<void> } | undefined;
  /** Books that were saved since they were opened. */
  const savedBooks = new WeakSet<LoadedBook>();
  /** The file each book was last saved to through the save window. */
  const targets = new WeakMap<LoadedBook, SaveTarget>();
  /** A built CBZ whose save window needs another click, and its notice. */
  let ready:
    | {
        book: LoadedBook;
        walkthrough: Walkthrough;
        pageOrder: readonly string[] | null;
        built: BuiltCbz;
        notice: number;
      }
    | undefined;

  /** Counts imports and opened books, so a late comparison can be ignored. */
  let documents = 0;
  /** Settles once the last import's pages were compared with the book's. */
  let importCheck: Promise<void> = Promise.resolve();

  const saveWindowFor = (book: LoadedBook | null) =>
    selectCanSaveAs({ book }) ? deps.saveWindow : undefined;

  const store = createStore<EditorState & EditorActions>()((set, get) => {
    /** Looks up the fingerprint and any draft for a book that just opened. */
    async function startAutosave(book: LoadedBook) {
      if (!autosave) return;
      try {
        const fingerprint = await book.cbz.fingerprint();
        if (get().book !== book) return;
        const found = await autosave.run(async (drafts) => {
          if (!drafts.available) throw new Error("IndexedDB is not available");
          return drafts.get(fingerprint);
        });
        if (get().book !== book) return;
        if (found && savedBooks.has(book)) {
          // The book was saved while the lookup ran; the draft is older than the file.
          void autosave.run((d) => d.delete(fingerprint)).catch(() => {});
          set({ fingerprint, pendingDraft: null });
          return;
        }
        const working = get().walkthrough;
        const differs =
          found !== undefined &&
          working !== null &&
          (JSON.stringify(found.walkthrough) !== JSON.stringify(working) ||
            !samePageOrder(
              pageOrderOf({
                book,
                pageOrder: storedPageOrder(book, found.pageOrder, found),
              }),
              pageOrderOf(get()),
            ));
        if (found && !differs) {
          void autosave.run((d) => d.delete(fingerprint)).catch(() => {});
        }
        set({ fingerprint, pendingDraft: differs ? found : null });
      } catch (error) {
        warnAutosaveFor(book, error);
      }
    }

    /** The CBZ to save: the one already built if it is still current. */
    async function buildCbz(
      book: LoadedBook,
      walkthrough: Walkthrough,
      pageOrder: readonly string[] | null,
      extraPages: ExtraPages,
    ): Promise<BuiltCbz> {
      const last = ready;
      ready = undefined;
      if (last) get().dismissNotice(last.notice);
      if (
        last?.book === book &&
        last.walkthrough === walkthrough &&
        last.pageOrder === pageOrder
      ) {
        return last.built;
      }
      if (!pageOrder) {
        const blob = await book.cbz.writeWalkthrough(walkthrough);
        return { blob, renames: new Map(), changedPages: null };
      }
      const inBook = new Set(book.pages.map((p) => p.path));
      const addedPages = new Map<string, Blob>();
      const addedPageEntries = new Map<string, string>();
      for (const path of pageOrder) {
        const image = inBook.has(path)
          ? undefined
          : await extraPageImage(path, extraPages);
        if (image) addedPages.set(path, image);
        const entry = extraPages.deletedPages.get(path)?.comicInfoEntry;
        if (image && entry) addedPageEntries.set(path, entry);
      }
      // Only undone blank pages and deleted pages can be missing (see `EditorState`).
      const ordered = new Set(pageOrder);
      const removedPages = [...inBook].filter((path) => !ordered.has(path));
      // Undo history and an undecided draft get the new names too, so no page
      // may take the name of a page or file that only they have.
      const reservedNames = [
        ...extraPages.blankPages.keys(),
        ...extraPages.deletedPages.keys(),
        ...draftFiles(),
      ];
      const changes = { addedPages, removedPages, reservedNames };
      const renames = book.cbz.pageRenames(walkthrough, pageOrder, changes);
      const changed =
        renames.size > 0 || addedPages.size > 0 || removedPages.length > 0;
      return {
        renames,
        changedPages: changed ? pageOrder : null,
        blob: await book.cbz.writeWalkthrough(walkthrough, {
          pageOrder,
          addedPageEntries,
          ...changes,
        }),
      };
    }

    /** Every file that an undecided draft names. */
    function draftFiles(): string[] {
      const draft = get().pendingDraft;
      if (!draft) return [];
      return [
        ...draft.walkthrough.pages.map((p) => p.file),
        ...(draft.blankPages?.keys() ?? []),
        ...(draft.deletedPages?.keys() ?? []),
      ];
    }

    /**
     * The pages of `book` that a save leaves out and that can't be drawn again,
     * and the paths of those whose image is damaged or too large to read.
     */
    async function readLeftOut(
      book: LoadedBook,
      savedPages: readonly string[],
      sizes: ReadonlyMap<string, PageSize>,
    ): Promise<{
      leftOut: ReadonlyMap<string, DeletedPage>;
      lost: ReadonlySet<string>;
    }> {
      const saved = new Set(savedPages);
      const { blankPages } = get();
      const leftOut = new Map<string, DeletedPage>();
      const lost = new Set<string>();
      const gone = book.pages.filter(
        ({ path }) => !saved.has(path) && !blankPages.has(path),
      );
      if (gone.length === 0) return { leftOut, lost };
      const entries = await book.cbz.comicInfoEntries();
      for (const { path } of gone) {
        const comicInfoEntry = entries.get(path);
        const size = sizes.get(path);
        try {
          const image = await book.cbz.readPage(path);
          leftOut.set(path, {
            image,
            ...(size && { size }),
            ...(comicInfoEntry && { comicInfoEntry }),
          });
        } catch (error) {
          if (!isUnreadablePage(error)) throw error;
          lost.add(path);
        }
      }
      return { leftOut, lost };
    }

    /**
     * After a save that renamed, added or left out pages, puts the saved copy
     * in place of the open book, so that drafts, exports and later saves match the file. The
     * document, undo history and any undecided draft get the new names, and the
     * images left out are kept for undo. Undo steps that need an image which is
     * damaged go, since staying with the old book would store drafts where the
     * saved file does not find them. If the copy can't be opened or anything else
     * fails, the old book does stay: it still saves correctly.
     */
    async function switchToSaved(
      book: LoadedBook,
      walkthrough: Walkthrough,
      savedPages: readonly string[],
      { renames, blob }: BuiltCbz,
    ) {
      const known = pageSizesOf(get());
      const sizes = new Map<string, PageSize>();
      for (const path of savedPages) {
        const size = known.get(path);
        if (size) sizes.set(path, size);
      }
      let saved: LoadedBook | undefined;
      let newFingerprint: string | null;
      let leftOut: ReadonlyMap<string, DeletedPage>;
      let lost: ReadonlySet<string>;
      try {
        ({ leftOut, lost } = await readLeftOut(book, savedPages, known));
        saved = await reopenSaved(
          book,
          blob,
          walkthrough,
          sizes,
          renames,
          deps.openCbz,
        );
        newFingerprint = autosave ? await saved.cbz.fingerprint() : null;
      } catch {
        void saved?.cbz.close().catch(() => undefined);
        return;
      }
      // From here to `set` nothing waits, so no edit can slip in between.
      const s = get();
      // A document or blank page that arrived meanwhile may have a name that a
      // saved page now has. Then the old book, whose names are safe, stays.
      const wasSaved = new Set(savedPages);
      const given = new Set(renames.values());
      const clashes = [
        ...(s.walkthrough?.pages.map((p) => p.file) ?? []),
        ...s.blankPages.keys(),
        ...s.deletedPages.keys(),
        ...draftFiles(),
      ].some((file) => !wasSaved.has(file) && given.has(file));
      const needsLost = ({ pageOrder }: Pick<Snapshot, "pageOrder">) =>
        lost.size > 0 &&
        pageOrderOf({ book, pageOrder }).some((f) => lost.has(f));
      // If the delete was undone meanwhile, only the old book has the page.
      if (s.book !== book || !s.walkthrough || clashes || needsLost(s)) {
        void saved.cbz.close().catch(() => undefined);
        return;
      }

      const newKeys = <T>(pages: ReadonlyMap<string, T>) =>
        new Map(
          [...pages].map(([path, page]) => [renames.get(path) ?? path, page]),
        );
      const blankPages = newKeys(s.blankPages);
      const deletedPages = newKeys(mergeDeletedPages(s.deletedPages, leftOut));
      for (const file of lost) deletedPages.delete(file);
      const newOrder = (
        order: readonly string[] | null | undefined,
        extraPages: ExtraPages = { blankPages, deletedPages },
      ) =>
        storedPageOrder(
          saved,
          pageOrderOf({ book, pageOrder: order ?? null })
            .filter((path) => !lost.has(path))
            .map((path) => renames.get(path) ?? path),
          extraPages,
        );
      const renamed = new Map<Walkthrough, Walkthrough>();
      const newNames = (doc: Walkthrough) => {
        let known = renamed.get(doc);
        if (!known) {
          known = renamePages(doc, renames);
          carryViewIdentity(doc, known);
          renamed.set(doc, known);
        }
        return known;
      };
      const newPoint = (point: Snapshot): Snapshot => ({
        ...point,
        walkthrough: newNames(point.walkthrough),
        pageOrder: newOrder(point.pageOrder),
      });
      const newEntry = (entry: HistoryEntry): HistoryEntry => ({
        ...entry,
        before: newPoint(entry.before),
        after: newPoint(entry.after),
      });
      /** The steps, nearest last, up to the first that needs a lost page. */
      const newHistory = (steps: readonly HistoryEntry[]) =>
        steps
          .slice(
            steps.findLastIndex(
              (e) => needsLost(e.before) || needsLost(e.after),
            ) + 1,
          )
          .map(newEntry);

      savedBooks.add(saved);
      const target = targets.get(book);
      if (target) targets.set(saved, target);
      const lookedUp = s.fingerprint !== null || noticedBook === book;
      if (noticedBook === book) noticedBook = saved;

      let pendingDraft: Draft | null = null;
      if (s.pendingDraft) {
        const {
          pageOrder: draftOrder,
          blankPages: draftBlanks = NO_BLANK_PAGES,
          deletedPages: draftDeleted = NO_DELETED_PAGES,
          ...draft
        } = s.pendingDraft;
        // The file now has blank pages that the draft leaves out, and may lack
        // pages that the draft has.
        const blanks = new Map([...blankPages, ...newKeys(draftBlanks)]);
        const deleted = mergeDeletedPages(deletedPages, newKeys(draftDeleted));
        const pageOrder = newOrder(draftOrder, {
          blankPages: blanks,
          deletedPages: deleted,
        });
        pendingDraft = {
          ...draft,
          walkthrough: newNames(draft.walkthrough),
          ...(pageOrder && { pageOrder }),
          ...draftExtras(saved, pageOrder, {
            blankPages: blanks,
            deletedPages: deleted,
          }),
        };
      }

      autosave?.cancel();
      set({
        book: saved,
        walkthrough: newNames(s.walkthrough),
        pageOrder: newOrder(s.pageOrder),
        blankPages,
        deletedPages,
        past: newHistory(s.past),
        future: newHistory(s.future),
        notices: [
          ...s.notices,
          ...[...lost].map((file) => ({
            id: nextNoticeId++,
            text: lostPageNotice(file),
          })),
        ],
        fingerprint: s.fingerprint === null ? null : newFingerprint,
        pendingDraft,
        previewOpen: false,
        saving: false,
      });
      void importCheck.then(() => book.cbz.close()).catch(() => undefined);

      const oldFingerprint = s.fingerprint;
      if (autosave && oldFingerprint && newFingerprint) {
        autosave
          .run(async (d) => {
            if (pendingDraft) await d.put(newFingerprint, pendingDraft);
            else await d.delete(newFingerprint);
            await d.delete(oldFingerprint);
          })
          .catch(() => {});
      } else if (!lookedUp) {
        void startAutosave(saved);
      }
    }

    /** Writes a file, counted in `writingFiles` until it is done. */
    async function writeFile(
      saveWindow: SaveWindow,
      target: SaveTarget,
      blob: Blob | Promise<Blob>,
    ) {
      set((s) => ({ writingFiles: s.writingFiles + 1 }));
      try {
        await saveWindow.write(target, await blob);
        incomplete.delete(target);
      } finally {
        set((s) => ({ writingFiles: s.writingFiles - 1 }));
      }
    }

    /**
     * Reports a write that may have left `name` empty. Shown even if another
     * book is open by now, and kept if one is loading (see `open`).
     */
    function reportDamage(name: string, canRetry: boolean) {
      damage = describeWriteError(name, false);
      set({ error: describeWriteError(name, canRetry) });
    }

    /** Keeps unsaved work safe after the file it was going to was damaged. */
    function keepDraftOf(
      book: LoadedBook,
      walkthrough: Walkthrough,
      pageOrder: readonly string[] | null,
      extraPages: ExtraPages,
      fingerprint: string | null,
    ) {
      if (get().book === book) {
        // The only intact copy may be in this tab, so warn before leaving it.
        set({ edited: true });
        scheduleAutosave();
        autosave?.flush();
      } else if (autosave && fingerprint) {
        // A stored draft is newer than what was being saved, so it wins.
        const draft = {
          walkthrough,
          ...(pageOrder && { pageOrder }),
          ...draftExtras(book, pageOrder, extraPages),
          fileName: book.fileName,
          savedAt: now(),
        };
        autosave
          .run(async (d) => {
            if (!(await d.get(fingerprint))) await d.put(fingerprint, draft);
          })
          .catch(() => {});
      }
    }

    /**
     * Writes the CBZ through the save window, or straight to the file chosen
     * before. If the browser refuses to open the window, it is downloaded.
     */
    async function writeThroughWindow(
      saveWindow: SaveWindow,
      book: LoadedBook,
      walkthrough: Walkthrough,
      pageOrder: readonly string[] | null,
      extraPages: ExtraPages,
      built: BuiltCbz,
      ask: boolean,
    ): Promise<{ saved: false } | { saved: true; name?: string }> {
      const { blob } = built;
      const { fingerprint } =
        get().book === book ? get() : { fingerprint: null };
      let target = ask ? undefined : targets.get(book);
      if (!target) {
        // Don't ask about a book that was replaced while its CBZ was built.
        if (get().book !== book) return { saved: false };
        const name = get().fileName ?? book.fileName;
        let picked: PickSaveResult;
        try {
          picked = await saveWindow.pick(name, CBZ_FILE_TYPE);
        } catch {
          // Nothing was picked, so no file was emptied.
          (deps.download ?? downloadBlob)(blob, name);
          return { saved: true };
        }
        if (picked.kind === "cancelled") return { saved: false };
        if (picked.kind === "needs-click") {
          if (get().book !== book) return { saved: false };
          const notice = nextNoticeId++;
          ready = { book, walkthrough, pageOrder, built, notice };
          set((s) => ({
            notices: [...s.notices, { id: notice, text: SAVE_NEEDS_CLICK }],
          }));
          return { saved: false };
        }
        // An existing file is empty from here until a write is done, so a
        // failure keeps it as the target: saving again fills it.
        target = picked.target;
        targets.set(book, target);
        incomplete.add(target);
      }

      try {
        await writeFile(saveWindow, target, blob);
      } catch (error) {
        // Ask again next time instead of failing on the same file forever.
        if (isTargetLost(error)) targets.delete(book);
        // A file that was written before still has its old contents.
        if (!incomplete.has(target)) throw error;
        const { book: current, status } = get();
        reportDamage(target.name, current === book && status !== "loading");
        keepDraftOf(book, walkthrough, pageOrder, extraPages, fingerprint);
        return { saved: false };
      }
      return { saved: true, name: target.name };
    }

    async function runSave(ask: boolean) {
      const { book, walkthrough, pageOrder, saving } = get();
      const { blankPages, deletedPages } = get();
      const extraPages = { blankPages, deletedPages };
      if (!book || !walkthrough || saving) return;
      set({ saving: true });
      const done = (async () => {
        try {
          // The click asked for by `ready` must open the window, even after Save as.
          const mustAsk = ask || ready?.book === book;
          // Built before the window opens: picking an existing file empties it.
          const built = await buildCbz(
            book,
            walkthrough,
            pageOrder,
            extraPages,
          );
          const saveWindow = saveWindowFor(book);
          let savedName: string | undefined;
          if (saveWindow) {
            const result = await writeThroughWindow(
              saveWindow,
              book,
              walkthrough,
              pageOrder,
              extraPages,
              built,
              mustAsk,
            );
            if (!result.saved) return;
            savedName = result.name;
          } else {
            (deps.download ?? downloadBlob)(built.blob, book.fileName);
          }
          savedBooks.add(book);
          // Another book may be open by now; only its own state is touched.
          if (get().book !== book) return;
          // Also clears the error of a failed write that this one made good.
          if (savedName !== undefined) {
            damage = undefined;
            set({ fileName: savedName, error: null });
          }
          // Edits made while writing are not in the file, so they stay unsaved.
          if (
            get().walkthrough === walkthrough &&
            get().pageOrder === pageOrder
          ) {
            set({ edited: false });
          }
          if (built.changedPages) {
            await switchToSaved(book, walkthrough, built.changedPages, built);
            // Switched (drafts are done), or another book was opened.
            if (get().book !== book) return;
          }
          const now = get();
          // An undecided draft is the user's to restore or discard.
          if (autosave && now.fingerprint && !now.pendingDraft) {
            const fingerprint = now.fingerprint;
            autosave.cancel();
            autosave.run((d) => d.delete(fingerprint)).catch(() => {});
            // Edits made while writing are still unsaved, so keep a draft of them.
            if (now.edited) scheduleAutosave();
          }
        } catch (error) {
          if (get().book === book) set({ error: describeSaveError(error) });
        } finally {
          if (get().book === book) set({ saving: false });
        }
      })();
      activeSave = { book, done };
      await done;
    }

    return {
      status: "empty",
      error: null,
      book: null,
      fileName: null,
      walkthrough: null,
      pageOrder: null,
      blankPages: NO_BLANK_PAGES,
      deletedPages: NO_DELETED_PAGES,
      editingPages: false,
      selectedView: 0,
      edited: false,
      saving: false,
      writingFiles: 0,
      notices: [],
      toast: null,
      tool: "select",
      selectedCell: null,
      selectedVertex: null,
      fingerprint: null,
      pendingDraft: null,
      past: [],
      future: [],
      previewOpen: false,
      gridOpen: false,
      helpOpen: false,

      async open(file) {
        const mine = ++latest;
        inFlight?.abort();
        const controller = new AbortController();
        inFlight = controller;
        // A warning raised while an earlier open was loading is kept.
        if (get().status !== "loading") damage = undefined;
        set({ status: "loading", error: damage ?? null });

        let loaded: LoadedBook;
        try {
          loaded = await deps.loadBook(file, controller.signal);
        } catch (error) {
          // The loader closes its own CBZ when it fails.
          if (mine !== latest) return;
          set({
            status: get().book ? "ready" : "empty",
            error: [damage, describeLoadError(error)].filter(Boolean).join(" "),
          });
          return;
        }

        if (mine !== latest) {
          await loaded.cbz.close().catch(() => undefined);
          return;
        }
        inFlight = undefined;
        documents++;
        const previous = get().book;
        // Nothing for the old book may be written once the new one is shown.
        autosave?.cancel();
        ready = undefined;
        // Repairing duplicates and filling missing cell ids is not a user edit, so `edited` stays false.
        // `book.walkthrough` stays the as-loaded document.
        set({
          status: "ready",
          // A file damaged while this book loaded must not go unnoticed.
          error: damage ?? null,
          book: loaded,
          fileName: loaded.fileName,
          walkthrough: ensureCellIds(
            repairDuplicates(loaded.walkthrough).walkthrough,
          ),
          pageOrder: null,
          blankPages: NO_BLANK_PAGES,
          deletedPages: NO_DELETED_PAGES,
          editingPages: false,
          selectedView: 0,
          edited: false,
          saving: false,
          selectedCell: null,
          selectedVertex: null,
          fingerprint: null,
          pendingDraft: null,
          past: [],
          future: [],
          previewOpen: false,
          gridOpen: false,
          notices: loaded.notices.map((text) => ({ id: nextNoticeId++, text })),
        });
        void startAutosave(loaded);
        if (previous) {
          // A Save still writing the old CBZ must finish before it is closed.
          const writing =
            activeSave?.book === previous ? activeSave.done : undefined;
          void (writing ?? Promise.resolve())
            .then(() => previous.cbz.close())
            .catch(() => undefined);
        }
      },

      applyEdit(result, options) {
        // Edits (pair, split, direction) can leave cells without ids; every
        // stored cell has a stable one. Returns the same object if none missing.
        const walkthrough = ensureCellIds(result.walkthrough);
        const state = get();
        // While a book loads, the screen is not editable; a late edit is dropped.
        if (state.status === "loading" || !state.book) {
          return;
        }
        let { blankPages, deletedPages } = state;
        if (options?.blankPage) {
          const { file, ...blank } = options.blankPage;
          blankPages = new Map([...blankPages, [file, blank]]);
        }
        const deleted = options?.deletedPage;
        // A blank page may come and go anyway.
        if (deleted !== undefined && !blankPages.has(deleted)) {
          deletedPages = mergeDeletedPages(
            deletedPages,
            new Map([[deleted, {}]]),
          );
        }
        const pageOrder = options?.pageOrder
          ? storedPageOrder(state.book, options.pageOrder, {
              blankPages,
              deletedPages,
            })
          : state.pageOrder;
        if (
          walkthrough === state.walkthrough &&
          samePageOrder(
            pageOrderOf({ book: state.book, pageOrder }),
            pageOrderOf(state),
          )
        ) {
          return;
        }
        const before = snapshot(state);
        const selectedView = clampIndex(
          options?.select ?? state.selectedView,
          walkthrough.views.length,
        );
        const selectedCell = validCell(
          walkthrough,
          selectedView,
          options?.selectCell,
        );
        const after = { walkthrough, pageOrder, selectedView, selectedCell };
        const key = options?.coalesce;
        const last = state.past[state.past.length - 1];
        let past = state.past;
        if (
          key !== undefined &&
          last?.coalesce === key &&
          state.future.length === 0
        ) {
          // Same run: keep where it started, move where it ends.
          past = [...state.past.slice(0, -1), { ...last, after }];
        } else if (before) {
          const entry: HistoryEntry = { before, after };
          if (key !== undefined) entry.coalesce = key;
          past = [...state.past, entry].slice(-HISTORY_LIMIT);
        }
        set({
          walkthrough,
          pageOrder,
          blankPages,
          deletedPages,
          edited: true,
          selectedView,
          selectedCell,
          selectedVertex: vertexOf(
            { walkthrough, selectedView, selectedCell },
            options?.selectVertex,
          ),
          toast: null, // It was about the document before this edit.
          past,
          future: [],
        });
      },

      undo() {
        const state = get();
        const entry = state.past[state.past.length - 1];
        if (!entry || state.status === "loading" || !state.book) return;
        set({
          ...restore(entry.before),
          past: state.past.slice(0, -1),
          future: [...state.future, { ...entry, coalesce: undefined }],
        });
      },

      redo() {
        const state = get();
        const entry = state.future[state.future.length - 1];
        if (!entry || state.status === "loading" || !state.book) return;
        set({
          ...restore(entry.after),
          past: [...state.past, { ...entry, coalesce: undefined }].slice(
            -HISTORY_LIMIT,
          ),
          future: state.future.slice(0, -1),
        });
      },

      selectView(index) {
        const count = get().walkthrough?.views.length ?? 0;
        const selectedView = clampIndex(index, count);
        set((s) => ({
          selectedView,
          selectedCell: selectedView === s.selectedView ? s.selectedCell : null,
          selectedVertex:
            selectedView === s.selectedView ? s.selectedVertex : null,
        }));
      },

      setTool(tool) {
        set({ tool, selectedVertex: null });
      },

      setEditingPages(on) {
        set({ editingPages: on });
      },

      openPreview() {
        const { book, walkthrough } = get();
        if (!book || !walkthrough || walkthrough.views.length === 0) return;
        set({ previewOpen: true });
      },

      closePreview() {
        set({ previewOpen: false });
      },

      openGrid() {
        const { book, walkthrough } = get();
        if (!book || !walkthrough || walkthrough.views.length === 0) return;
        set({ gridOpen: true });
      },

      closeGrid() {
        set({ gridOpen: false });
      },

      openHelp() {
        set({ helpOpen: true });
      },

      closeHelp() {
        set({ helpOpen: false });
      },

      selectCell(index) {
        const { walkthrough, selectedView } = get();
        set({
          selectedCell: validCell(walkthrough, selectedView, index),
          selectedVertex: null,
        });
      },

      selectVertex(index) {
        set((s) => ({ selectedVertex: vertexOf(s, index) }));
      },

      save: () => runSave(false),

      saveAs: () => runSave(true),

      async exportJson() {
        const { book, walkthrough } = get();
        if (!book || !walkthrough) return;
        const name = "walkthrough.json";
        const failed = "The walkthrough could not be exported. Try again.";
        // Checked before a file is picked, which would empty it.
        try {
          serializeWalkthrough(walkthrough);
        } catch (error) {
          set({
            error:
              error instanceof TypeError
                ? "The walkthrough is not valid, so it could not be exported."
                : failed,
          });
          return;
        }
        const build = async () =>
          new Blob(
            [serializeWalkthrough(await withPageHashes(book, walkthrough))],
            { type: "application/json" },
          );
        const download = async () => {
          try {
            (deps.download ?? downloadBlob)(await build(), name);
          } catch {
            set({ error: failed });
          }
        };
        const saveWindow = saveWindowFor(book);
        if (!saveWindow) return download();
        let picked: PickSaveResult;
        try {
          picked = await saveWindow.pick(name, JSON_FILE_TYPE);
        } catch {
          return download();
        }
        if (picked.kind === "cancelled") return;
        if (picked.kind === "needs-click") {
          set({ error: failed });
          return;
        }
        try {
          await writeFile(saveWindow, picked.target, build());
        } catch {
          reportDamage(picked.target.name, false);
        }
      },

      importJson(text) {
        const { book, status, blankPages, deletedPages } = get();
        if (!book || status === "loading") return;
        const sizes = pageSizesOf(get());
        const readWith = (order: readonly string[]) =>
          walkthroughFromJson(
            text,
            order.map((path) => ({ path })),
            sizes,
          );
        const current = pageOrderOf(get());
        let read = readWith(current);
        let order = current;
        if (read.ok) {
          order = importedPageOrder(
            current,
            read.walkthrough,
            book.pages.map((p) => p.path),
            blankPages,
            deletedPages,
          );
          // Its notices tell which pages are missing.
          if (!samePageOrder(order, current)) read = readWith(order);
        }
        if (!read.ok) {
          set({ error: describeImportError(read.reason) });
          return;
        }
        set({
          error: null,
          walkthrough: ensureCellIds(
            repairDuplicates(read.walkthrough).walkthrough,
          ),
          pageOrder: storedPageOrder(book, order, get()),
          selectedView: 0,
          selectedCell: null,
          selectedVertex: null,
          edited: true,
          // Importing replaces unsaved work found for this book; autosave resumes.
          pendingDraft: null,
          past: [],
          future: [],
          previewOpen: false,
          gridOpen: false,
          notices: read.notices.map((text) => ({ id: nextNoticeId++, text })),
        });
        const mine = ++documents;
        importCheck = countChangedPages(book, read.walkthrough).then(
          (changed) => {
            if (changed === 0 || mine !== documents) return;
            const text = changedPagesNotice(changed);
            set((s) => ({
              notices: [...s.notices, { id: nextNoticeId++, text }],
            }));
          },
        );
      },

      restoreDraft() {
        const { pendingDraft, book } = get();
        if (!pendingDraft || !book) return;
        // Those inserted since the book was opened stay known: a save that is
        // still running may add one, and their names must not be used again.
        const blankPages = new Map([
          ...get().blankPages,
          ...(pendingDraft.blankPages ?? NO_BLANK_PAGES),
        ]);
        const deletedPages = mergeDeletedPages(
          get().deletedPages,
          pendingDraft.deletedPages ?? NO_DELETED_PAGES,
        );
        set({
          walkthrough: ensureCellIds(
            repairDuplicates(pendingDraft.walkthrough).walkthrough,
          ),
          pageOrder: storedPageOrder(book, pendingDraft.pageOrder, {
            blankPages,
            deletedPages,
          }),
          blankPages,
          deletedPages,
          edited: true,
          selectedView: 0,
          selectedCell: null,
          selectedVertex: null,
          pendingDraft: null,
          past: [],
          future: [],
          previewOpen: false,
          gridOpen: false,
        });
      },

      discardDraft() {
        const { pendingDraft, fingerprint } = get();
        if (!pendingDraft || !fingerprint) return;
        set({ pendingDraft: null });
        autosave?.run((d) => d.delete(fingerprint)).catch(() => {});
      },

      flushDraft() {
        autosave?.flush();
      },

      dismissNotice(id) {
        set((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
      },

      dismissError() {
        damage = undefined;
        set({ error: null });
      },

      showError(message) {
        set({ error: message });
      },

      showToast(message) {
        set({ toast: { id: nextNoticeId++, text: message } });
      },

      dismissToast(id) {
        if (get().toast?.id === id) set({ toast: null });
      },
    };
  });

  /** Debounced write of the working copy; re-checks everything when it fires. */
  function scheduleAutosave() {
    const { book, fingerprint } = store.getState();
    if (!autosave || !book || !fingerprint) return;
    autosave.schedule(
      () => {
        const s = store.getState();
        if (
          s.book !== book ||
          s.fingerprint !== fingerprint ||
          s.pendingDraft ||
          !s.edited ||
          !s.walkthrough
        ) {
          return undefined;
        }
        return {
          fingerprint,
          draft: {
            walkthrough: s.walkthrough,
            ...(s.pageOrder && { pageOrder: s.pageOrder }),
            ...draftExtras(book, s.pageOrder, s),
            fileName: s.fileName ?? book.fileName,
            savedAt: now(),
          },
        };
      },
      (error) => warnAutosaveFor(book, error),
    );
  }

  function warnAutosaveFor(book: LoadedBook, error: unknown) {
    if (noticedBook === book || store.getState().book !== book) return;
    noticedBook = book;
    const reason = error instanceof Error ? error.message : "unknown error";
    store.setState((s) => ({
      notices: [
        ...s.notices,
        { id: nextNoticeId++, text: `Autosave is unavailable: ${reason}` },
      ],
    }));
  }

  if (autosave) {
    store.subscribe((s, prev) => {
      if (
        s.walkthrough !== prev.walkthrough ||
        s.pageOrder !== prev.pageOrder ||
        s.pendingDraft !== prev.pendingDraft ||
        s.fingerprint !== prev.fingerprint
      ) {
        if (s.edited && s.fingerprint && !s.pendingDraft) scheduleAutosave();
      }
    });
  }

  return store;
}
