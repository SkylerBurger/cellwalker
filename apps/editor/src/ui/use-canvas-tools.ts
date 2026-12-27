import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { RectShape } from "@cellwalker/format";
import type { Camera, Point, Viewport } from "@cellwalker/geometry";
import {
  lockCorner,
  lockedCorner,
  moveLock,
  type CornerLock,
} from "../canvas/axis-lock.js";
import { screenToView } from "../canvas/camera.js";
import {
  canLockBox,
  draftRect,
  finalRect,
  viewUnits,
} from "../canvas/tools.js";
import { addCell } from "../model/cells.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { usePolygonTool, type PolygonPreview } from "./use-polygon-tool.js";
import { useSelectTool, type SelectPreview } from "./use-select-tool.js";
import { isInCellList } from "./cell-list-target.js";
import { DRAG_THRESHOLD_PX } from "./drag-threshold.js";
import { setGestureActive } from "./gesture-state.js";
import { modalIsOpen } from "./modal-state.js";
import { listenForShift } from "./shift-key.js";

export interface CanvasToolsInput {
  /** Total view width W. */
  viewWidth: number;
  cameraRef: { readonly current: Camera };
  /** The latest viewport (read when an event fires). */
  getViewport: () => Viewport;
  /** Client coordinates to canvas-surface screen coordinates. */
  screenPoint: (clientX: number, clientY: number) => Point;
}

export interface CanvasTools {
  /** The box being dragged, in view coordinates, or null. */
  draft: RectShape | null;
  /** The select tool's dragged shape, or null. */
  preview: SelectPreview | null;
  /** The polygon being drawn, or null. */
  polygon: PolygonPreview | null;
  /** Whether a polygon draft has points (Backspace belongs to it). */
  hasPolygonDraft: boolean;
  /** Removes the polygon draft's last point; true if there was a draft. */
  undoPolygonPoint(): boolean;
  /** Whether a box or select drag is in progress (read at key time). */
  isDragging(): boolean;
  onPointerDown(event: PointerEvent<HTMLElement>): void;
  onPointerMove(event: PointerEvent<HTMLElement>): void;
  onPointerUp(event: PointerEvent<HTMLElement>): void;
  /** Pointer cancelled or capture lost: drop the gesture without an edit. */
  onPointerCancel(event: PointerEvent<HTMLElement>): void;
}

interface Gesture {
  id: number;
  start: Point;
  /** The view the drag began in. */
  view: number;
  /** The latest pointer position. */
  pointer: Point;
  /** Set while Shift, pressed during the drag, limits the corner's movement. */
  lock: CornerLock | null;
}

/** Records a pointer move and returns where the dragged corner is now. */
function moveCorner(
  g: Gesture,
  pointer: Point,
  shiftKey: boolean,
  zoom: number,
): Point {
  g.pointer = pointer;
  // Shift may have been released where the keyup could not be seen.
  if (!shiftKey) g.lock = null;
  if (g.lock) {
    g.lock = moveLock(g.lock, pointer, viewUnits(DRAG_THRESHOLD_PX, zoom));
  }
  return lockedCorner(g.lock, pointer);
}

/**
 * The box tool's drag gesture. The in-progress box is local state; the
 * walkthrough changes once, on release. Plain left button only: the caller
 * routes panning (middle button, Space) before calling these.
 */
export function useCanvasTools(input: CanvasToolsInput): CanvasTools {
  const tool = useEditor((s) => s.tool);
  const [draft, setDraft] = useState<RectShape | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const select = useSelectTool(input);
  const polygon = usePolygonTool(input);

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
    setDraft(null);
  }, []);

  // Unmounting mid-drag must not leave the shortcuts blocked.
  useEffect(() => () => setGestureActive(false), []);

  // Escape cancels a drag in progress.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (modalIsOpen()) return;
      if (isInCellList(event.target)) return;
      // Already used, to cancel a reorder drag (which loses the focus).
      if (event.defaultPrevented) return;
      if (event.key === "Escape" && gesture.current) cancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancel]);

  // Pressing Shift mid-drag holds the corner where it is; releasing frees it.
  // Shift pressed before the box has any size is ignored until pressed again:
  // it would lock the corner to the start, and the box would stay flat.
  useEffect(
    () =>
      listenForShift((down) => {
        const g = gesture.current;
        if (!g || down === (g.lock !== null)) return;
        const { viewWidth, cameraRef } = latest.current;
        const zoom = cameraRef.current.zoom;
        if (down && !canLockBox(g.start, g.pointer, viewWidth, zoom)) return;
        g.lock = down ? lockCorner(g.pointer) : null;
        const corner = lockedCorner(g.lock, g.pointer);
        setDraft(draftRect(g.start, corner, viewWidth));
      }),
    [],
  );

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (tool !== "box" || event.button !== 0 || gesture.current) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const start = viewPoint(event);
      gesture.current = {
        id: event.pointerId,
        start,
        view: editorStore.getState().selectedView,
        pointer: start,
        lock: null,
      };
      setGestureActive(true);
      setDraft(draftRect(start, start, latest.current.viewWidth));
    },
    [tool, viewPoint],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const g = gesture.current;
      if (!g || g.id !== event.pointerId) return;
      const { viewWidth, cameraRef } = latest.current;
      const corner = moveCorner(
        g,
        viewPoint(event),
        event.shiftKey,
        cameraRef.current.zoom,
      );
      setDraft(draftRect(g.start, corner, viewWidth));
    },
    [viewPoint],
  );

  const onPointerUp = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const g = gesture.current;
      if (!g || g.id !== event.pointerId) return;
      const { viewWidth, cameraRef } = latest.current;
      const state = editorStore.getState();
      // Switching tool or view mid-drag drops the box.
      const stale = state.tool !== "box" || state.selectedView !== g.view;
      const zoom = cameraRef.current.zoom;
      const corner = moveCorner(g, viewPoint(event), event.shiftKey, zoom);
      const rect = finalRect(g.start, corner, viewWidth, zoom);
      cancel();
      if (!rect || stale) return;
      const { walkthrough, selectedView, applyEdit } = state;
      if (!walkthrough) return;
      const cell = walkthrough.views[selectedView]?.cells.length;
      if (cell === undefined) return;
      applyEdit(addCell(walkthrough, selectedView, rect), {
        selectCell: cell,
      });
    },
    [cancel, viewPoint],
  );

  const onPointerCancel = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (gesture.current?.id === event.pointerId) cancel();
    },
    [cancel],
  );

  // Each gesture starts only under its own tool; moves and releases go to
  // both, so a drag outlives a tool switch and then ends without an edit.
  return {
    // A gesture left over from a tool switch mid-drag is not shown.
    draft: tool === "box" ? draft : null,
    preview: tool === "select" ? select.preview : null,
    polygon: polygon.draft,
    hasPolygonDraft: polygon.hasDraft,
    undoPolygonPoint: polygon.undoPoint,
    isDragging: () => gesture.current !== null || select.isDragging(),
    onPointerDown(event) {
      onPointerDown(event);
      select.onPointerDown(event);
      polygon.onPointerDown(event);
    },
    onPointerMove(event) {
      onPointerMove(event);
      select.onPointerMove(event);
      polygon.onPointerMove(event);
    },
    onPointerUp(event) {
      onPointerUp(event);
      select.onPointerUp(event);
    },
    onPointerCancel(event) {
      onPointerCancel(event);
      select.onPointerCancel(event);
    },
  };
}
