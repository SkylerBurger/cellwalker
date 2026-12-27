import { Redo2, Undo2 } from "lucide-react";
import { selectCanRedo, selectCanUndo } from "../state/editor-store.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { IconButton } from "./IconButton.js";
import { usePolygonDraft } from "./polygon-draft-state.js";
import { shortcutKeys } from "./shortcuts.js";

/**
 * Undo and redo, for touch screens and for finding the feature. Off while a
 * polygon is being drawn, because either could drop it for good.
 */
export function HistoryButtons() {
  const hasBook = useEditor((s) => s.book !== null);
  const canUndo = useEditor(selectCanUndo);
  const canRedo = useEditor(selectCanRedo);
  const drawing = usePolygonDraft() !== null;
  return (
    <>
      <IconButton
        label="Undo"
        icon={Undo2}
        keys={shortcutKeys("undo")}
        unavailable={!hasBook || !canUndo || drawing}
        onClick={() => editorStore.getState().undo()}
      />
      <IconButton
        label="Redo"
        icon={Redo2}
        keys={shortcutKeys("redo")}
        unavailable={!hasBook || !canRedo || drawing}
        onClick={() => editorStore.getState().redo()}
      />
    </>
  );
}
