import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { PolygonShape, Shape } from "@cellwalker/format";
import type { Point } from "@cellwalker/geometry";
import { nextVertexLock, type CornerLock } from "../canvas/axis-lock.js";
import { cellsAt, nextCellDown } from "../canvas/stack.js";
import { screenToView } from "../canvas/camera.js";
import {
  dragShape,
  RECT_HANDLES,
  type Drag,
} from "../canvas/select-gesture.js";
import type { RectHandle } from "../canvas/shape-edit.js";
import { MIN_BOX_PX, viewUnits } from "../canvas/tools.js";
import { updateCellShape } from "../model/cells.js";
import { editorStore } from "../state/app-store.js";
import { DRAG_THRESHOLD_PX } from "./drag-threshold.js";
import { setGestureActive } from "./gesture-state.js";
import { modalIsOpen } from "./modal-state.js";
import { listenForShift } from "./shift-key.js";
import type { CanvasToolsInput } from "./use-canvas-tools.js";
import { isInCellList } from "./cell-list-target.js";

export interface SelectPreview {
  cell: number;
  shape: Shape;
}

export interface SelectTool {
  /** The dragged cell's shape while a drag is active, or null. */
  preview: SelectPreview | null;
  /** Whether a press on a cell or handle is in progress (read at key time). */
  isDragging(): boolean;
  onPointerDown(event: PointerEvent<HTMLElement>): void;
  onPointerMove(event: PointerEvent<HTMLElement>): void;
  onPointerUp(event: PointerEvent<HTMLElement>): void;
  onPointerCancel(event: PointerEvent<HTMLElement>): void;
}

interface Gesture {
  id: number;
  drag: Drag;
  cell: number;
  view: number;
  original: Shape;
  /** The shape as shown now. */
  shape: Shape;
  start: Point;
  /** The latest pointer position. */
  pointer: Point;
  /** Set while Shift limits a vertex's movement. */
  lock: CornerLock | null;
  startClient: Point;
  active: boolean;
  /** A move press on a cell that was already selected (CW-43 cycling). */
  wasSelected: boolean;
}

const cellShape = (view: number, cell: number): Shape | undefined =>
  editorStore.getState().walkthrough?.views[view]?.cells[cell]?.shape;

/** What a press landed on, from the DOM: a handle, a cell, or nothing. */
function pressTarget(
  event: PointerEvent<HTMLElement>,
  shape: Shape | undefined,
): { drag: Drag } | { cell: number } | null {
  const target = event.target;
  if (!(target instanceof Element)) return null;
  if (shape) {
    const handle =
      target.closest<SVGElement>("[data-handle]")?.dataset["handle"];
    if (
      shape.type === "rect" &&
      handle &&
      (RECT_HANDLES as readonly string[]).includes(handle)
    ) {
      return { drag: { kind: "resize", handle: handle as RectHandle } };
    }
    const vertex =
      target.closest<SVGElement>("[data-vertex]")?.dataset["vertex"];
    if (shape.type === "polygon" && vertex !== undefined) {
      const index = Number(vertex);
      if (Number.isInteger(index)) return { drag: { kind: "vertex", index } };
    }
  }
  const cell = target.closest<SVGElement>("[data-cell]")?.dataset["cell"];
  return cell !== undefined && Number.isInteger(Number(cell))
    ? { cell: Number(cell) }
    : null;
}

/** Records where the pointer and Shift are, and returns the shape to show. */
function dragTo(
  g: Gesture,
  pointer: Point,
  shift: boolean,
  W: number,
  zoom: number,
): Shape {
  if (g.drag.kind === "vertex") {
    const at = (g.shape as PolygonShape).points[g.drag.index];
    if (at) {
      const threshold = viewUnits(DRAG_THRESHOLD_PX, zoom);
      g.lock = nextVertexLock(g.lock, shift, at, g.pointer, pointer, threshold);
    }
  }
  g.pointer = pointer;
  if (g.active) {
    const minSize = viewUnits(MIN_BOX_PX, zoom);
    g.shape = dragShape(
      g.drag,
      g.original,
      g.start,
      pointer,
      W,
      minSize,
      g.lock,
    );
  }
  return g.shape;
}

/**
 * The select tool: click selects, drag moves, handles resize or move
 * vertices (in one direction while Shift is held). The preview is local state;
 * the walkthrough changes once, on release. Panning is routed away by the
 * caller before these run.
 */
export function useSelectTool(input: CanvasToolsInput): SelectTool {
  const [preview, setPreview] = useState<SelectPreview | null>(null);
  const gesture = useRef<Gesture | null>(null);

  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
  });

  const viewPoint = useCallback((event: PointerEvent<HTMLElement>): Point => {
    const { cameraRef, getViewport, screenPoint } = latest.current;
    return screenToView(
      cameraRef.current,
      getViewport(),
      screenPoint(event.clientX, event.clientY),
    );
  }, []);

  const cancel = useCallback(() => {
    gesture.current = null;
    setGestureActive(false);
    setPreview(null);
  }, []);

  // Unmounting mid-drag must not leave the shortcuts blocked.
  useEffect(() => () => setGestureActive(false), []);

  // Escape cancels a drag; with none, it clears the selection.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isInCellList(event.target)) return;
      // Already used, to cancel a reorder drag (which loses the focus).
      if (event.defaultPrevented) return;
      if (modalIsOpen()) return;
      if (gesture.current) return cancel();
      const state = editorStore.getState();
      if (state.tool !== "select" || state.selectedCell === null) return;
      if (modalIsOpen()) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.matches("input, textarea, select"))
      ) {
        return;
      }
      state.selectCell(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancel]);

  const shapeFor = useCallback(
    (g: Gesture, event: PointerEvent<HTMLElement>) => {
      const { viewWidth, cameraRef } = latest.current;
      const { zoom } = cameraRef.current;
      return dragTo(g, viewPoint(event), event.shiftKey, viewWidth, zoom);
    },
    [viewPoint],
  );

  // Shift locks and frees a dragged vertex without the pointer moving.
  useEffect(
    () =>
      listenForShift((down) => {
        const g = gesture.current;
        if (!g || g.drag.kind !== "vertex") return;
        const { viewWidth, cameraRef } = latest.current;
        const { zoom } = cameraRef.current;
        const shape = dragTo(g, g.pointer, down, viewWidth, zoom);
        if (g.active) setPreview({ cell: g.cell, shape });
      }),
    [],
  );

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const state = editorStore.getState();
      if (state.tool !== "select" || event.button !== 0 || gesture.current) {
        return;
      }
      const view = state.selectedView;
      const selected = state.selectedCell;
      const hit = pressTarget(
        event,
        selected === null ? undefined : cellShape(view, selected),
      );
      let cell: number;
      let drag: Drag;
      if (hit && "drag" in hit && selected !== null) {
        cell = selected;
        drag = hit.drag;
      } else if (hit && "cell" in hit) {
        cell = hit.cell;
        drag = { kind: "move" };
        state.selectCell(cell);
      } else {
        state.selectCell(null);
        return;
      }
      const original = cellShape(view, cell);
      if (!original) return;
      if (
        drag.kind === "move" &&
        !["rect", "polygon"].includes(original.type)
      ) {
        return; // `full` and unknown shapes can be selected, not moved.
      }
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const start = viewPoint(event);
      gesture.current = {
        id: event.pointerId,
        drag,
        cell,
        view,
        original,
        shape: original,
        start,
        pointer: start,
        lock: null,
        startClient: [event.clientX, event.clientY],
        active: false,
        wasSelected: drag.kind === "move" && cell === selected,
      };
      setGestureActive(true);
    },
    [viewPoint],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const g = gesture.current;
      if (!g || g.id !== event.pointerId) return;
      if (!g.active) {
        const moved = Math.hypot(
          event.clientX - g.startClient[0],
          event.clientY - g.startClient[1],
        );
        g.active = moved >= DRAG_THRESHOLD_PX;
      }
      const shape = shapeFor(g, event);
      if (g.active) setPreview({ cell: g.cell, shape });
    },
    [shapeFor],
  );

  const onPointerUp = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const g = gesture.current;
      if (!g || g.id !== event.pointerId) return;
      const shape = g.active ? shapeFor(g, event) : g.original;
      cancel();
      const state = editorStore.getState();
      const { walkthrough } = state;
      // Switching tool or view, or an edit elsewhere, drops the drag.
      const stale =
        state.tool !== "select" ||
        state.selectedView !== g.view ||
        cellShape(g.view, g.cell) !== g.original;
      if (shape === g.original) {
        // CW-43: a click on the already-selected cell cycles down the
        // stack of overlapping cells under the pointer.
        if (!stale && !g.active && g.wasSelected && g.drag.kind === "move") {
          const cells = walkthrough?.views[g.view]?.cells ?? [];
          const next = nextCellDown(
            cellsAt(
              cells.map((c) => c.shape),
              g.start,
            ),
            g.cell,
          );
          if (next !== null) state.selectCell(next);
        }
        return;
      }
      if (stale || !walkthrough) return;
      state.applyEdit(updateCellShape(walkthrough, g.view, g.cell, shape), {
        selectCell: g.cell,
      });
    },
    [cancel, shapeFor],
  );

  const onPointerCancel = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (gesture.current?.id === event.pointerId) cancel();
    },
    [cancel],
  );

  const isDragging = useCallback(() => gesture.current !== null, []);

  return {
    preview,
    isDragging,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  };
}
