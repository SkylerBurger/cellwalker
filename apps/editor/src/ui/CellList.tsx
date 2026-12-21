import { DragDropProvider } from "@dnd-kit/react";
import { isSortable, useSortable } from "@dnd-kit/react/sortable";
import { useEffect, useRef } from "react";
import {
  cellRows,
  deleteCell,
  reorderCell,
  selectRow,
  type CellRow,
} from "../state/cell-list-actions.js";
import { editorStore, useEditor } from "../state/app-store.js";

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
          onDragEnd={(event) => {
            if (event.canceled) return;
            const { source } = event.operation;
            if (!isSortable(source)) return;
            // One drop is one edit; the store's new order re-renders the rows.
            reorderCell(editorStore, source.initialIndex, source.index);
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
