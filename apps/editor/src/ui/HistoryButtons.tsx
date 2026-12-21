import { selectCanRedo, selectCanUndo } from "../state/editor-store.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { shortcutTitle } from "./shortcuts.js";

/** Undo and redo, for touch screens and for finding the feature. */
export function HistoryButtons() {
  const hasBook = useEditor((s) => s.book !== null);
  const canUndo = useEditor(selectCanUndo);
  const canRedo = useEditor(selectCanRedo);
  return (
    <>
      <button
        type="button"
        className="button"
        disabled={!hasBook || !canUndo}
        title={shortcutTitle("Undo", "undo")}
        onClick={() => editorStore.getState().undo()}
      >
        <span aria-hidden="true">↶ </span>Undo
      </button>
      <button
        type="button"
        className="button"
        disabled={!hasBook || !canRedo}
        title={shortcutTitle("Redo", "redo")}
        onClick={() => editorStore.getState().redo()}
      >
        <span aria-hidden="true">↷ </span>Redo
      </button>
    </>
  );
}

/** Opens the keyboard shortcut help. Shown in the book header, so only with a book. */
export function HelpButton() {
  return (
    <button
      type="button"
      className="button"
      aria-label="Keyboard shortcuts"
      aria-haspopup="dialog"
      title={shortcutTitle("Keyboard shortcuts", "help")}
      onClick={() => editorStore.getState().openHelp()}
    >
      ?
    </button>
  );
}
