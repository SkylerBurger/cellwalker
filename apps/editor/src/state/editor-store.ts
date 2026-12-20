import type { Walkthrough } from "@cellwalker/format";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { LoadedBook } from "../book/load-book.js";
import { describeLoadError } from "../book/messages.js";
import type { EditResult } from "../model/index.js";

export interface Notice {
  id: number;
  text: string;
}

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
  notices: Notice[];
}

export interface EditorActions {
  /** Opens a book. The latest call wins: older, unfinished ones are discarded. */
  open(file: File): Promise<void>;
  /**
   * Applies an edit's walkthrough. The selection stays on the same index
   * (clamped) unless `select` names the view to select afterwards, which an
   * edit that inserts views before the selected one should do. Does nothing
   * while a book is loading.
   */
  applyEdit(result: EditResult, options?: ApplyEditOptions): void;
  selectView(index: number): void;
  dismissNotice(id: number): void;
  dismissError(): void;
  /** Shows an error that did not come from opening a book. */
  showError(message: string): void;
}

export interface ApplyEditOptions {
  /** Index in the edited walkthrough's views. */
  select?: number;
}

export type EditorStore = StoreApi<EditorState & EditorActions>;

export interface EditorDeps {
  loadBook(file: File, signal: AbortSignal): Promise<LoadedBook>;
}

const clampIndex = (index: number, count: number) =>
  Math.max(0, Math.min(Math.trunc(index) || 0, count - 1));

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
    notices: [],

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
      set({
        status: "ready",
        error: null,
        book: loaded,
        walkthrough: loaded.walkthrough,
        selectedView: 0,
        edited: false,
        notices: loaded.notices.map((text) => ({ id: nextNoticeId++, text })),
      });
      await previous?.cbz.close().catch(() => undefined);
    },

    applyEdit({ walkthrough }, options) {
      const state = get();
      // While a book loads, the screen is not editable; a late edit is dropped.
      if (
        state.status === "loading" ||
        !state.book ||
        walkthrough === state.walkthrough
      ) {
        return;
      }
      set({
        walkthrough,
        edited: true,
        selectedView: clampIndex(
          options?.select ?? state.selectedView,
          walkthrough.views.length,
        ),
      });
    },

    selectView(index) {
      const count = get().walkthrough?.views.length ?? 0;
      set({ selectedView: clampIndex(index, count) });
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
