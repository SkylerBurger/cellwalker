import { CbzError } from "@cellwalker/cbz";
import { serializeWalkthrough, type Walkthrough } from "@cellwalker/format";
import { createStore, type StoreApi } from "zustand/vanilla";
import { downloadBlob } from "../book/download.js";
import { walkthroughFromJson, type LoadedBook } from "../book/load-book.js";
import { describeLoadError } from "../book/messages.js";
import {
  ensureCellIds,
  repairDuplicates,
  type EditResult,
} from "../model/index.js";

export interface Notice {
  id: number;
  text: string;
}

export type Tool = "select" | "box" | "polygon";

export type EditorStatus = "empty" | "loading" | "ready";

export interface EditorState {
  /** "loading" can also show while a book is still open (a replacement is loading). */
  status: EditorStatus;
  error: string | null;
  book: LoadedBook | null;
  walkthrough: Walkthrough | null;
  selectedView: number;
  /** True once an edit changed the walkthrough since the book was opened. */
  edited: boolean;
  /** True while Save is writing the CBZ. */
  saving: boolean;
  notices: Notice[];
  /** The active canvas tool. Kept when a book is opened. */
  tool: Tool;
  /** Index into the selected view's cells, or null when no cell is selected. */
  selectedCell: number | null;
}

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
  /** Selects a view; the cell selection is cleared if the view changes. */
  selectView(index: number): void;
  setTool(tool: Tool): void;
  /** Selects a cell of the selected view; anything else clears the selection. */
  selectCell(index: number | null): void;
  /**
   * Writes the walkthrough into the CBZ and downloads it under the original
   * file name. Clears `edited` if nothing changed meanwhile; failures go to
   * `showError`. Does nothing without a book or while already saving.
   */
  save(): Promise<void>;
  /**
   * Downloads the walkthrough as `walkthrough.json`. Does not change `edited`,
   * since the CBZ is still unsaved. Failures go to the error state.
   */
  exportJson(): void;
  /**
   * Replaces the walkthrough with the one in `text`, read like an opened
   * book's (lenient parse, repairs, notices). Marks the book edited and resets
   * the selection. If the text cannot be used, the current walkthrough stays
   * and an error is shown. Does not ask first; the caller should if `edited`.
   */
  importJson(text: string): void;
  dismissNotice(id: number): void;
  dismissError(): void;
  /** Shows an error that did not come from opening a book. */
  showError(message: string): void;
}

export interface ApplyEditOptions {
  /** Index in the edited walkthrough's views. */
  select?: number;
  /** Cell index to select in the edited walkthrough's selected view. */
  selectCell?: number | null;
}

export type EditorStore = StoreApi<EditorState & EditorActions>;

export interface EditorDeps {
  loadBook(file: File, signal: AbortSignal): Promise<LoadedBook>;
  /** Hands the saved file to the user. Default: a browser download. */
  download?(blob: Blob, fileName: string): void;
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

function describeSaveError(error: unknown): string {
  if (error instanceof CbzError && error.code === "invalid-walkthrough") {
    return "The walkthrough is not valid, so it could not be saved.";
  }
  return "The file could not be saved. Try again.";
}

function describeImportError(reason: string): string {
  return `That file can't be imported (${reason}).`;
}

export function createEditorStore(deps: EditorDeps): EditorStore {
  let latest = 0;
  let inFlight: AbortController | undefined;
  let nextNoticeId = 1;

  return createStore<EditorState & EditorActions>()((set, get) => ({
    status: "empty",
    error: null,
    book: null,
    walkthrough: null,
    selectedView: 0,
    edited: false,
    saving: false,
    notices: [],
    tool: "select",
    selectedCell: null,

    async open(file) {
      const mine = ++latest;
      inFlight?.abort();
      const controller = new AbortController();
      inFlight = controller;
      set({ status: "loading", error: null });

      let loaded: LoadedBook;
      try {
        loaded = await deps.loadBook(file, controller.signal);
      } catch (error) {
        // The loader closes its own CBZ when it fails.
        if (mine !== latest) return;
        set({
          status: get().book ? "ready" : "empty",
          error: describeLoadError(error),
        });
        return;
      }

      if (mine !== latest) {
        await loaded.cbz.close().catch(() => undefined);
        return;
      }
      inFlight = undefined;
      const previous = get().book;
      // Repairing duplicates and filling missing cell ids is not a user edit, so `edited` stays false.
      // `book.walkthrough` stays the as-loaded document.
      set({
        status: "ready",
        error: null,
        book: loaded,
        walkthrough: ensureCellIds(
          repairDuplicates(loaded.walkthrough).walkthrough,
        ),
        selectedView: 0,
        edited: false,
        selectedCell: null,
        notices: loaded.notices.map((text) => ({ id: nextNoticeId++, text })),
      });
      await previous?.cbz.close().catch(() => undefined);
    },

    applyEdit(result, options) {
      // Edits (pair, split, direction) can leave cells without ids; every
      // stored cell has a stable one. Returns the same object if none missing.
      const walkthrough = ensureCellIds(result.walkthrough);
      const state = get();
      // While a book loads, the screen is not editable; a late edit is dropped.
      if (
        state.status === "loading" ||
        !state.book ||
        walkthrough === state.walkthrough
      ) {
        return;
      }
      const selectedView = clampIndex(
        options?.select ?? state.selectedView,
        walkthrough.views.length,
      );
      set({
        walkthrough,
        edited: true,
        selectedView,
        selectedCell: validCell(walkthrough, selectedView, options?.selectCell),
      });
    },

    selectView(index) {
      const count = get().walkthrough?.views.length ?? 0;
      const selectedView = clampIndex(index, count);
      set((s) => ({
        selectedView,
        selectedCell: selectedView === s.selectedView ? s.selectedCell : null,
      }));
    },

    setTool(tool) {
      set({ tool });
    },

    selectCell(index) {
      const { walkthrough, selectedView } = get();
      set({ selectedCell: validCell(walkthrough, selectedView, index) });
    },

    async save() {
      const { book, walkthrough, saving } = get();
      if (!book || !walkthrough || saving) return;
      set({ saving: true });
      try {
        const blob = await book.cbz.writeWalkthrough(walkthrough);
        (deps.download ?? downloadBlob)(blob, book.fileName);
        // Edits made while writing are not in the file, so they stay unsaved.
        const now = get();
        if (now.book === book && now.walkthrough === walkthrough) {
          set({ edited: false });
        }
      } catch (error) {
        set({ error: describeSaveError(error) });
      } finally {
        set({ saving: false });
      }
    },

    exportJson() {
      const { walkthrough } = get();
      if (!walkthrough) return;
      try {
        const text = serializeWalkthrough(walkthrough);
        (deps.download ?? downloadBlob)(
          new Blob([text], { type: "application/json" }),
          "walkthrough.json",
        );
      } catch (error) {
        set({
          error:
            error instanceof TypeError
              ? "The walkthrough is not valid, so it could not be exported."
              : "The walkthrough could not be exported. Try again.",
        });
      }
    },

    importJson(text) {
      const { book, status } = get();
      if (!book || status === "loading") return;
      const read = walkthroughFromJson(text, book.pages, book.sizes);
      if (!read.ok) {
        set({ error: describeImportError(read.reason) });
        return;
      }
      set({
        error: null,
        walkthrough: ensureCellIds(
          repairDuplicates(read.walkthrough).walkthrough,
        ),
        selectedView: 0,
        selectedCell: null,
        edited: true,
        notices: read.notices.map((text) => ({ id: nextNoticeId++, text })),
      });
    },

    dismissNotice(id) {
      set((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
    },

    dismissError() {
      set({ error: null });
    },

    showError(message) {
      set({ error: message });
    },
  }));
}
