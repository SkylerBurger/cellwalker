import { DragDropProvider } from "@dnd-kit/react";
import { isSortable, useSortable } from "@dnd-kit/react/sortable";
import { Copy, GripVertical, Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";
import {
  beginCellDrag,
  cellRows,
  deleteCell,
  dropCell,
  duplicateCell,
  selectRow,
  type CellDrag,
  type CellRow,
} from "../state/cell-list-actions.js";
import { usePreferences } from "../state/app-preferences.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { setGestureActive } from "./gesture-state.js";
import { IconButton } from "./IconButton.js";
import { shortcutKeys } from "./shortcuts.js";

function Row({ row, selected }: { row: CellRow; selected: boolean }) {
  const { ref, handleRef, isDragging } = useSortable({
    id: row.id,
    index: row.index,
  });
  return (
    <li
      ref={ref}
      data-cell-index={row.index}
      className={`cell-row${selected ? " is-selected" : ""}${isDragging ? " is-dragging" : ""}`}
    >
      <IconButton
        ref={handleRef}
        className="cell-row-grip"
        label={`Reorder cell ${row.number}`}
        icon={GripVertical}
      />
      <button
        type="button"
        className="cell-row-select"
        aria-current={selected ? "true" : undefined}
        onClick={() => selectRow(editorStore, row.index)}
      >
        <span className="cell-number">{row.number}</span>
        <span className="cell-row-label">{row.label}</span>
      </button>
      <IconButton
        className="cell-row-duplicate"
        label={`Duplicate cell ${row.number}`}
        icon={Copy}
        keys={shortcutKeys("duplicate-cell")}
        onClick={() => duplicateCell(editorStore, row.index)}
      />
      <IconButton
        className="cell-row-delete"
        label={`Delete cell ${row.number}`}
        icon={Trash2}
        // The key is off inside the cell list.
        keys="Delete (on the canvas)"
        onClick={() => deleteCell(editorStore, row.index)}
      />
    </li>
  );
}

/** The selected view's cells in reading order; drag a grip to reorder. */
export function CellList() {
  const walkthrough = useEditor((s) => s.walkthrough);
  const viewIndex = useEditor((s) => s.selectedView);
  const selectedCell = useEditor((s) => s.selectedCell);
  const open = usePreferences((s) => s.panels.side);
  const listRef = useRef<HTMLOListElement>(null);
  const rows = cellRows(walkthrough, viewIndex);
  /** What the current drag grabbed; checked on drop, since undo may intervene. */
  const dragRef = useRef<CellDrag | null>(null);
  /** Cancels the current drag. */
  const cancelDragRef = useRef<(() => void) | null>(null);

  // A reorder drag is a gesture: shortcuts stand down until it ends. Never
  // leave the flag set if the list goes away mid-drag.
  useEffect(
    () => () => {
      dragRef.current = null;
      setGestureActive(false);
    },
    [],
  );

  // Hiding the panel keeps the list mounted. A keyboard drag would carry on
  // unseen, and its next key press could drop the cell anywhere.
  useEffect(() => {
    if (open || !dragRef.current) return;
    dragRef.current = null;
    setGestureActive(false);
    cancelDragRef.current?.();
  }, [open]);

  // Keep the selected row visible when the selection changes elsewhere. A
  // hidden list can't scroll, so catch up when the panel opens.
  useEffect(() => {
    if (selectedCell === null) return;
    listRef.current
      ?.querySelector(`[data-cell-index="${selectedCell}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedCell, open]);

  if (!walkthrough) return null;

  return (
    // The canvas shortcuts look for this class (see cell-list-target.ts).
    <div className="cell-list">
      {rows.length === 0 ? (
        <p className="cell-list-empty">
          No cells yet — draw one with the Box (B) or Polygon (P) tool.
        </p>
      ) : (
        <DragDropProvider
          onDragStart={(event, manager) => {
            const { source } = event.operation;
            if (!isSortable(source)) return;
            dragRef.current = beginCellDrag(editorStore, String(source.id));
            cancelDragRef.current = () =>
              manager.actions.stop({ canceled: true });
            setGestureActive(true);
          }}
          onDragEnd={(event) => {
            const drag = dragRef.current;
            dragRef.current = null;
            setGestureActive(false);
            if (event.canceled || !drag) return;
            const { source } = event.operation;
            if (!isSortable(source)) return;
            // One drop is one edit; the store's new order re-renders the rows.
            dropCell(editorStore, drag, source.index);
          }}
        >
          <ol ref={listRef} className="cell-rows">
            {rows.map((row) => (
              <Row
                key={row.id}
                row={row}
                selected={row.index === selectedCell}
              />
            ))}
          </ol>
        </DragDropProvider>
      )}
    </div>
  );
}
