import { useStore } from "zustand";
import { installLeaveHandlers } from "../autosave/lifecycle.js";
import { openDraftStore } from "../autosave/draft-store.js";
import { openBook } from "../book/open-book.js";
import { pickSaveFile, writeToTarget } from "../book/save-file.js";
import {
  createEditorStore,
  type EditorActions,
  type EditorState,
} from "./editor-store.js";

/** The one store the app uses. */
export const editorStore = createEditorStore({
  loadBook: (file, signal) => openBook(file, { signal }),
  saveWindow: { pick: pickSaveFile, write: writeToTarget },
  drafts: openDraftStore(),
});

export function useEditor<T>(
  selector: (state: EditorState & EditorActions) => T,
): T {
  return useStore(editorStore, selector);
}

/** Opens a book, asking first if unsaved edits would be lost. */
export function requestOpen(file: File): void {
  const state = editorStore.getState();
  if (
    state.edited &&
    !window.confirm(
      "You have unsaved edits to this book. Open another book and lose them?",
    )
  ) {
    return;
  }
  void state.open(file);
}

/** Imports walkthrough JSON, asking first if unsaved work would be replaced. */
export function requestImport(text: string): void {
  const state = editorStore.getState();
  if (
    (state.edited || state.pendingDraft) &&
    !window.confirm(
      "Importing replaces your current walkthrough and any unsaved work found for this book. Continue?",
    )
  ) {
    return;
  }
  state.importJson(text);
}

installLeaveHandlers(editorStore, document, window);
