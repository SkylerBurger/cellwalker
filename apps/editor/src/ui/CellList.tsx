import { DragDropProvider } from "@dnd-kit/react";
import { isSortable, useSortable } from "@dnd-kit/react/sortable";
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
import { editorStore, useEditor } from "../state/app-store.js";
import { setGestureActive } from "./gesture-state.js";
import { shortcutTitle } from "./shortcuts.js";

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
      <button
        type="button"
        ref={handleRef}
        className="cell-row-grip"
        aria-label={`Reorder cell ${row.number}`}
      >
        <span aria-hidden="true">⋮⋮</span>
      </button>
      <button
        type="button"
        className="cell-row-select"
        aria-current={selected ? "true" : undefined}
        onClick={() => selectRow(editorStore, row.index)}
      >
        <span className="cell-number">{row.number}</span>
        <span className="cell-row-label">{row.label}</span>
      </button>
      <button
        type="button"
        className="cell-row-duplicate"
        aria-label={`Duplicate cell ${row.number}`}
        title={shortcutTitle("Duplicate", "duplicate-cell")}
        onClick={() => duplicateCell(editorStore, row.index)}
      >
        {/* Drawn, not a character: "⧉" is missing from many system fonts. */}
        <svg
          aria-hidden="true"
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
        >
          <path d="M3.5 8.5h-3v-8h8v3" />
          <rect x="3.5" y="3.5" width="8" height="8" />
        </svg>
      </button>
      <button
        type="button"
        className="cell-row-delete"
        aria-label={`Delete cell ${row.number}`}
        onClick={() => deleteCell(editorStore, row.index)}
      >
        <span aria-hidden="true">×</span>
      </button>
    </li>
  );
}

/** The selected view's cells in reading order; drag a grip to reorder. */
export function CellList() {
  const walkthrough = useEditor((s) => s.walkthrough);
  const viewIndex = useEditor((s) => s.selectedView);
  const selectedCell = useEditor((s) => s.selectedCell);
  const listRef = useRef<HTMLOListElement>(null);
  const rows = cellRows(walkthrough, viewIndex);
  /** What the current drag grabbed; checked on drop, since undo may intervene. */
  const dragRef = useRef<CellDrag | null>(null);

  // A reorder drag is a gesture: shortcuts stand down until it ends. Never
  // leave the flag set if the list goes away mid-drag.
  useEffect(
    () => () => {
      dragRef.current = null;
      setGestureActive(false);
    },
    [],
  );

  // Keep the selected row visible when the selection changes elsewhere.
  useEffect(() => {
    if (selectedCell === null) return;
    listRef.current
      ?.querySelector(`[data-cell-index="${selectedCell}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedCell]);

  if (!walkthrough) return null;

  return (
    <aside className="cell-list" aria-label="Cells">
      <h2 className="cell-list-header">
        Cells <span className="cell-list-count">{rows.length}</span>
      </h2>
      {rows.length === 0 ? (
        <p className="cell-list-empty">
          No cells yet — draw one with the Box (B) or Polygon (P) tool.
        </p>
      ) : (
        <DragDropProvider
          onDragStart={(event) => {
            const { source } = event.operation;
            if (!isSortable(source)) return;
            dragRef.current = beginCellDrag(editorStore, String(source.id));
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
    </aside>
  );
}
