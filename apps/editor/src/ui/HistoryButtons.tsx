import { Keyboard, Redo2, Undo2 } from "lucide-react";
import { selectCanRedo, selectCanUndo } from "../state/editor-store.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { IconButton } from "./IconButton.js";
import { shortcutKeys } from "./shortcuts.js";

/** Undo and redo, for touch screens and for finding the feature. */
export function HistoryButtons() {
  const hasBook = useEditor((s) => s.book !== null);
  const canUndo = useEditor(selectCanUndo);
  const canRedo = useEditor(selectCanRedo);
  return (
    <>
      <IconButton
        label="Undo"
        icon={Undo2}
        keys={shortcutKeys("undo")}
        unavailable={!hasBook || !canUndo}
        onClick={() => editorStore.getState().undo()}
      />
      <IconButton
        label="Redo"
        icon={Redo2}
        keys={shortcutKeys("redo")}
        unavailable={!hasBook || !canRedo}
        onClick={() => editorStore.getState().redo()}
      />
    </>
  );
}

/** Opens the keyboard shortcut help. Shown in the book header, so only with a book. */
export function HelpButton() {
  return (
    <IconButton
      label="Keyboard shortcuts"
      icon={Keyboard}
      keys={shortcutKeys("help")}
      aria-haspopup="dialog"
      onClick={() => editorStore.getState().openHelp()}
    />
  );
}
