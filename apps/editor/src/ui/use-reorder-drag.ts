import type { DragDropEventHandlers } from "@dnd-kit/react";
import { isSortable } from "@dnd-kit/react/sortable";
import { useEffect, useRef } from "react";
import { setGestureActive } from "./gesture-state.js";

export interface ReorderDragOptions<Drag> {
  /** False while the list or its grips are hidden; hiding them cancels a drag. */
  open: boolean;
  /** Notes what was grabbed, or returns null to ignore the drag. */
  begin(id: string): Drag | null;
  /** Moves what was grabbed to an index in the list. */
  drop(drag: Drag, to: number): void;
  /** Called after a drag was cancelled because `open` became false. */
  onHidden?(): void;
}

/**
 * Handlers for a `DragDropProvider` around a sortable list, where one drop is
 * one edit. What was grabbed is noted at the start, since undo may intervene.
 */
export function useReorderDrag<Drag>({
  open,
  begin,
  drop,
  onHidden,
}: ReorderDragOptions<Drag>): Pick<
  DragDropEventHandlers,
  "onDragStart" | "onDragEnd"
> {
  const dragRef = useRef<Drag | null>(null);
  const hidden = useRef(onHidden);
  useEffect(() => {
    hidden.current = onHidden;
  });
  /** Cancels the current drag. */
  const cancelRef = useRef<(() => void) | null>(null);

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
  // unseen, and its next key press could drop the item anywhere.
  useEffect(() => {
    if (open || !dragRef.current) return;
    dragRef.current = null;
    setGestureActive(false);
    cancelRef.current?.();
    hidden.current?.();
  }, [open]);

  return {
    onDragStart(event, manager) {
      const { source } = event.operation;
      if (!isSortable(source)) return;
      dragRef.current = begin(String(source.id));
      cancelRef.current = () => manager.actions.stop({ canceled: true });
      setGestureActive(true);
    },
    onDragEnd(event) {
      const drag = dragRef.current;
      dragRef.current = null;
      setGestureActive(false);
      if (event.canceled || !drag) return;
      const { source } = event.operation;
      if (!isSortable(source)) return;
      drop(drag, source.index);
    },
  };
}
