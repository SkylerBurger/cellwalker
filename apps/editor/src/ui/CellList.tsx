import { DragDropProvider } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { Copy, GripVertical, Trash2, VectorSquare } from "lucide-react";
import { useEffect, useRef } from "react";
import {
  beginCellDrag,
  cellRows,
  convertToPolygon,
  deleteCell,
  dropCell,
  duplicateCell,
  selectRow,
  type CellDrag,
  type CellRow,
} from "../state/cell-list-actions.js";
import { usePreferences } from "../state/app-preferences.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { IconButton } from "./IconButton.js";
import { usePolygonDraft } from "./polygon-draft-state.js";
import { shortcutKeys } from "./shortcuts.js";
import { useReorderDrag } from "./use-reorder-drag.js";

function Row({ row, selected }: { row: CellRow; selected: boolean }) {
  // Converting and duplicating switch the tool, which would drop the polygon
  // being drawn for good: undo can't bring it back.
  const drawing = usePolygonDraft() !== null;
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
      {row.isBox && (
        <IconButton
          className="cell-row-convert"
          label={`Convert cell ${row.number} to a polygon`}
          icon={VectorSquare}
          keys="Alt+click a corner (on the canvas)"
          unavailable={drawing}
          onClick={(event) => {
            // This button goes away with the box; keep the focus in the row.
            event.currentTarget
              .closest(".cell-row")
              ?.querySelector<HTMLElement>(".cell-row-select")
              ?.focus();
            convertToPolygon(editorStore, row.index);
          }}
        />
      )}
      <IconButton
        className="cell-row-duplicate"
        label={`Duplicate cell ${row.number}`}
        icon={Copy}
        keys={shortcutKeys("duplicate-cell")}
        unavailable={drawing}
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
  const dragHandlers = useReorderDrag<CellDrag>({
    open,
    begin: (id) => beginCellDrag(editorStore, id),
    // The store's new order re-renders the rows.
    drop: (drag, to) => dropCell(editorStore, drag, to),
  });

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
        <DragDropProvider {...dragHandlers}>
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
