import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { PolygonShape, Shape } from "@panelwalker/format";
import type { Point } from "@panelwalker/geometry";
import { nextVertexLock, type CornerLock } from "../canvas/axis-lock.js";
import { cellsAt, nextCellDown } from "../canvas/stack.js";
import { screenToView } from "../canvas/camera.js";
import {
  altPress,
  dragShape,
  RECT_HANDLES,
  type Drag,
} from "../canvas/select-gesture.js";
import type { RectHandle } from "../canvas/shape-edit.js";
import { MIN_BOX_PX, viewUnits } from "../canvas/tools.js";
import { updateCellShape } from "../model/cells.js";
import { editorStore } from "../state/app-store.js";
import { selectedVertexIndex } from "../state/editor-store.js";
import { DRAG_THRESHOLD_PX } from "./drag-threshold.js";
import { setGestureActive } from "./gesture-state.js";
import { modalIsOpen } from "./modal-state.js";
import { listenForShift } from "./shift-key.js";
import type { CanvasToolsInput } from "./use-canvas-tools.js";
import type { EdgePanSource } from "./use-edge-pan.js";
import { onlyAlt, useAltHover } from "./use-alt-hover.js";
import { isInCellList } from "./cell-list-target.js";

export interface SelectPreview {
  cell: number;
  shape: Shape;
  /** The dragged vertex, or null. */
  vertex: number | null;
  /** The dragged box handle, or null. */
  handle: RectHandle | null;
  /** The pointer, screen px. */
  pointer: Point;
}

export interface SelectTool {
  /** The dragged cell's shape while a drag is active, or null. */
  preview: SelectPreview | null;
  /** Where the pointer hovers while Alt is held, screen px, or null. */
  altPoint: Point | null;
  /** Whether a press on a cell or handle is in progress (read at key time). */
  isDragging(): boolean;
  /** Lets a drag pan the canvas at its edge. */
  edgePan: EdgePanSource;
  onPointerDown(event: PointerEvent<HTMLElement>): void;
  onPointerMove(event: PointerEvent<HTMLElement>): void;
  onPointerUp(event: PointerEvent<HTMLElement>): void;
  onPointerCancel(event: PointerEvent<HTMLElement>): void;
  onPointerLeave(): void;
}

interface Gesture {
  id: number;
  drag: Drag;
  cell: number;
  view: number;
  /** The cell's shape when the press began. */
  original: Shape;
  /** What the drag changes: `original`, plus what an Alt press did to it. */
  base: Shape;
  /** The shape as shown now. */
  shape: Shape;
  start: Point;
  /** The latest pointer position, screen px: panning mid-drag moves the view under it. */
  screen: Point;
  /** Set while Shift limits a vertex's movement. */
  lock: CornerLock | null;
  startClient: Point;
  active: boolean;
  /** A move press on a cell that was already selected (CW-43 cycling). */
  wasSelected: boolean;
}

const cellShape = (view: number, cell: number): Shape | undefined =>
  editorStore.getState().walkthrough?.views[view]?.cells[cell]?.shape;

/**
 * Whether the select tool has a shape selected that Alt works on: it adds a
 * vertex to a polygon, and turns a box into one.
 */
function altApplies(): boolean {
  const { tool, selectedView, selectedCell } = editorStore.getState();
  if (modalIsOpen() || tool !== "select" || selectedCell === null) return false;
  const type = cellShape(selectedView, selectedCell)?.type;
  return type === "polygon" || type === "rect";
}

const previewOf = (g: Gesture): SelectPreview => ({
  cell: g.cell,
  shape: g.shape,
  vertex: g.drag.kind === "vertex" ? g.drag.index : null,
  handle: g.drag.kind === "resize" ? g.drag.handle : null,
  pointer: g.screen,
});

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
  screen: Point,
  shift: boolean,
  { cameraRef, getViewport, viewWidth }: CanvasToolsInput,
): Shape {
  if (g.drag.kind === "vertex") {
    const at = (g.shape as PolygonShape).points[g.drag.index];
    if (at) {
      g.lock = nextVertexLock(
        g.lock,
        shift,
        at,
        g.screen,
        screen,
        DRAG_THRESHOLD_PX,
      );
    }
  }
  g.screen = screen;
  if (g.active) {
    const camera = cameraRef.current;
    g.shape = dragShape(
      g.drag,
      g.base,
      g.start,
      screenToView(camera, getViewport(), screen),
      viewWidth,
      viewUnits(MIN_BOX_PX, camera.zoom),
      g.lock,
    );
  }
  return g.shape;
}

/**
 * The select tool: click selects a cell or a vertex, drag moves, handles resize
 * or move vertices (in one direction while Shift is held), and Alt adds one or
 * turns a box into a polygon at a corner. The preview is local state; the
 * walkthrough changes once, on release. Panning is routed away by the caller
 * before these run.
 */
export function useSelectTool(input: CanvasToolsInput): SelectTool {
  const [preview, setPreview] = useState<SelectPreview | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const alt = useAltHover(altApplies);
  const { move: moveAlt, hide: hideAlt } = alt;

  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
  });

  const cancel = useCallback(() => {
    gesture.current = null;
    setGestureActive(false);
    setPreview(null);
  }, []);

  // Unmounting mid-drag must not leave the shortcuts blocked.
  useEffect(() => () => setGestureActive(false), []);

  // Escape cancels a drag; with none, it clears the vertex selection, then the
  // cell's.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isInCellList(event.target)) return;
      // Already used, to cancel a reorder drag (which loses the focus).
      if (event.defaultPrevented) return;
      if (modalIsOpen()) return;
      if (gesture.current) return cancel();
      const state = editorStore.getState();
      if (state.tool !== "select" || state.selectedCell === null) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.matches("input, textarea, select"))
      ) {
        return;
      }
      if (selectedVertexIndex(state) !== null) state.selectVertex(null);
      else state.selectCell(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancel]);

  const shapeFor = useCallback(
    (g: Gesture, event: PointerEvent<HTMLElement>) => {
      const screen = latest.current.screenPoint(event.clientX, event.clientY);
      return dragTo(g, screen, event.shiftKey, latest.current);
    },
    [],
  );

  // Shift locks and frees a dragged vertex without the pointer moving.
  useEffect(
    () =>
      listenForShift((down) => {
        const g = gesture.current;
        if (!g || g.drag.kind !== "vertex") return;
        dragTo(g, g.screen, down, latest.current);
        if (g.active) setPreview(previewOf(g));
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
      const { cameraRef, getViewport, screenPoint } = latest.current;
      const screen = screenPoint(event.clientX, event.clientY);
      const start = screenToView(cameraRef.current, getViewport(), screen);
      const selectedShape =
        selected === null ? undefined : cellShape(view, selected);
      const alted = onlyAlt(event)
        ? altPress(selectedShape, start, cameraRef.current.zoom)
        : null;
      const hit = pressTarget(event, selectedShape);
      let cell: number;
      let drag: Drag;
      if (alted && selected !== null) {
        cell = selected;
        drag = { kind: "vertex", index: alted.index };
      } else if (hit && "drag" in hit && selected !== null) {
        cell = selected;
        drag = hit.drag;
        if (drag.kind === "vertex") state.selectVertex(drag.index);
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
      hideAlt();
      const base = alted?.base ?? original;
      gesture.current = {
        id: event.pointerId,
        drag,
        cell,
        view,
        original,
        base,
        shape: base,
        start,
        screen,
        lock: null,
        startClient: [event.clientX, event.clientY],
        active: false,
        wasSelected: drag.kind === "move" && cell === selected,
      };
      setGestureActive(true);
      // Show the vertex now, not once it is dragged or released.
      if (alted) setPreview(previewOf(gesture.current));
    },
    [hideAlt],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const g = gesture.current;
      moveAlt(
        event,
        latest.current.screenPoint(event.clientX, event.clientY),
        !g,
      );
      if (!g || g.id !== event.pointerId) return;
      if (!g.active) {
        const moved = Math.hypot(
          event.clientX - g.startClient[0],
          event.clientY - g.startClient[1],
        );
        g.active = moved >= DRAG_THRESHOLD_PX;
      }
      shapeFor(g, event);
      if (g.active) setPreview(previewOf(g));
    },
    [moveAlt, shapeFor],
  );

  const onPointerUp = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const g = gesture.current;
      if (!g || g.id !== event.pointerId) return;
      const shape = g.active ? shapeFor(g, event) : g.base;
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
        ...(g.drag.kind === "vertex" && { selectVertex: g.drag.index }),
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

  const edgePointer = () => {
    const g = gesture.current;
    const { tool, selectedView } = editorStore.getState();
    return g?.active && tool === "select" && selectedView === g.view
      ? g.screen
      : null;
  };
  const follow = () => {
    const g = gesture.current;
    if (!g) return;
    // A lock lasts as long as Shift is held.
    dragTo(g, g.screen, g.lock !== null, latest.current);
    setPreview(previewOf(g));
  };

  return {
    preview,
    altPoint: alt.point,
    isDragging,
    edgePan: { edgePointer, follow, delay: 0 },
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onPointerLeave: alt.leave,
  };
}
