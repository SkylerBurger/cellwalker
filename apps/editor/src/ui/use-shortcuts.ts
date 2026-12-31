import { useEffect } from "react";
import { removeCell } from "../model/cells.js";
import { editorStore } from "../state/app-store.js";
import {
  selectRedoStaysOnView,
  selectUndoStaysOnView,
} from "../state/editor-store.js";
import { duplicateCell } from "../state/cell-list-actions.js";
import { deleteSelectedVertex } from "../state/vertex-actions.js";
import { fullscreen } from "./fullscreen.js";
import { gestureIsActive } from "./gesture-state.js";
import { isInCellList } from "./cell-list-target.js";
import { modalIsOpen } from "./modal-state.js";
import { focusPageField } from "./page-field-focus.js";
import { getPolygonDraft } from "./polygon-draft-state.js";
import {
  isClaimedOnly,
  isTextEntryInputType,
  matchShortcut,
  type ShortcutContext,
  type ShortcutId,
  type ShortcutTarget,
} from "./shortcuts.js";

const TYPING =
  "textarea, select, [contenteditable]:not([contenteditable=false])";
const INTERACTIVE =
  "button, a[href], summary, input, textarea, select, [role=button], [role=link], [role=menuitem], [role=tab], [role=checkbox], [role=switch]";

/** Classifies an event target for the keymap's guards. */
export function describeTarget(target: EventTarget | null): ShortcutTarget {
  const el = target instanceof Element ? target : null;
  const input = el?.closest("input") ?? null;
  return {
    typing:
      el !== null &&
      (el.closest(TYPING) !== null ||
        (el instanceof HTMLElement && el.isContentEditable) ||
        (input !== null && isTextEntryInputType(input.type))),
    interactive: el !== null && el.closest(INTERACTIVE) !== null,
    inCellList: isInCellList(target),
  };
}

/** Runs a shortcut against the editor store. */
export function runShortcut(id: ShortcutId) {
  const state = editorStore.getState();
  switch (id) {
    case "undo":
      return state.undo();
    case "redo":
      return state.redo();
    case "tool-select":
      return state.setTool("select");
    case "tool-box":
      return state.setTool("box");
    case "tool-polygon":
      return state.setTool("polygon");
    case "view-previous":
      return state.selectView(state.selectedView - 1);
    case "view-next":
      return state.selectView(state.selectedView + 1);
    case "go-to-page":
      return focusPageField();
    case "page-grid":
      return state.openGrid();
    case "delete-cell": {
      if (deleteSelectedVertex(editorStore)) return;
      const { walkthrough, selectedCell, selectedView } = state;
      if (!walkthrough || selectedCell === null) return;
      return state.applyEdit(
        removeCell(walkthrough, selectedView, selectedCell),
      );
    }
    case "duplicate-cell": {
      if (state.selectedCell === null) return;
      return duplicateCell(editorStore, state.selectedCell);
    }
    case "close-polygon":
      return getPolygonDraft()?.close();
    case "preview":
      return state.openPreview();
    case "fullscreen":
      return void fullscreen.toggle();
    case "help":
      return state.openHelp();
  }
}

/**
 * Drops the auto-repeats of a held Esc before anything sees them. Holding it
 * leaves fullscreen, and must not cancel, close and clear one thing after
 * another on the way. Mount it once.
 */
export function useSingleEscape() {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || !event.repeat) return;
      event.preventDefault(); // Else the browser closes an open dialog.
      event.stopPropagation();
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
}

/** One window keydown listener for the global shortcuts. Mount it once. */
export function useShortcuts() {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const state = editorStore.getState();
      const context: ShortcutContext = {
        modalOpen: modalIsOpen(),
        gestureActive: gestureIsActive(),
        hasBook: state.book !== null && state.status === "ready",
        tool: state.tool,
        selectedCell: state.selectedCell,
        polygonDraft: getPolygonDraft() !== null,
        undoStaysOnView: selectUndoStaysOnView(state),
        redoStaysOnView: selectRedoStaysOnView(state),
        target: describeTarget(event.target),
      };
      if (isClaimedOnly(event, context)) return event.preventDefault();
      const id = matchShortcut(event, context);
      if (!id) return;
      event.preventDefault();
      runShortcut(id);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
