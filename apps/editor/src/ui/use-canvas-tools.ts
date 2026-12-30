import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { RectShape } from "@panelwalker/format";
import type { Camera, Point, Viewport } from "@panelwalker/geometry";
import {
  lockCorner,
  lockedCorner,
  moveLock,
  type CornerLock,
} from "../canvas/axis-lock.js";
import { screenToView } from "../canvas/camera.js";
import { clampPoint } from "../canvas/shape-edit.js";
import { canLockBox, draftRect, finalRect } from "../canvas/tools.js";
import { addCell } from "../model/cells.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { usePolygonTool, type PolygonDraft } from "./use-polygon-tool.js";
import { useSelectTool, type SelectPreview } from "./use-select-tool.js";
import { isInCellList } from "./cell-list-target.js";
import { DRAG_THRESHOLD_PX } from "./drag-threshold.js";
import { setGestureActive } from "./gesture-state.js";
import { modalIsOpen } from "./modal-state.js";
import { listenForShift } from "./shift-key.js";
import { useEdgePan } from "./use-edge-pan.js";

export interface CanvasToolsInput {
  /** Total view width W. */
  viewWidth: number;
  cameraRef: { readonly current: Camera };
  /** The latest viewport (read when an event fires). */
  getViewport: () => Viewport;
  /** Client coordinates to canvas-surface screen coordinates. */
  screenPoint: (clientX: number, clientY: number) => Point;
  /** Pans by screen px; false if the pan limits kept the camera in place. */
  panBy: (dx: number, dy: number) => boolean;
}

/** The box being drawn. */
export interface BoxDraft {
  /** In view coordinates. */
  rect: RectShape;
  /** The dragged corner, where Shift and the view's edge let it be. */
  corner: Point;
  /** The pointer, screen px. */
  pointer: Point;
}

export interface CanvasTools {
  /** The box being drawn, or null. */
  draft: BoxDraft | null;
  /** The select tool's dragged shape, or null. */
  preview: SelectPreview | null;
  /** Where the pointer hovers while Alt is held, screen px, or null. */
  altPoint: Point | null;
  /** The polygon being drawn, or null. */
  polygon: PolygonDraft | null;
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
  onPointerLeave(): void;
}

interface Gesture {
  id: number;
  start: Point;
  /** Where the press was, screen px. */
  pressed: Point;
  /** The pointer has moved far enough to be a drag, not a click. */
  moved: boolean;
  /** The view the drag began in. */
  view: number;
  /** The latest pointer position, screen px: panning mid-drag moves the view under it. */
  screen: Point;
  /** The dragged corner as shown now. */
  corner: Point;
  /** Set while Shift, pressed during the drag, limits the corner's movement. */
  lock: CornerLock | null;
}

/** Records a pointer move and returns where the dragged corner is now. */
function moveCorner(
  g: Gesture,
  screen: Point,
  shiftKey: boolean,
  { cameraRef, getViewport }: CanvasToolsInput,
): Point {
  g.screen = screen;
  g.moved ||=
    Math.hypot(screen[0] - g.pressed[0], screen[1] - g.pressed[1]) >=
    DRAG_THRESHOLD_PX;
  // Shift may have been released where the keyup could not be seen.
  if (!shiftKey) g.lock = null;
  if (g.lock) g.lock = moveLock(g.lock, screen, DRAG_THRESHOLD_PX);
  const pointer = screenToView(cameraRef.current, getViewport(), screen);
  g.corner = lockedCorner(g.lock, pointer);
  return g.corner;
}

function draftOf(g: Gesture, viewWidth: number): BoxDraft | null {
  const rect = draftRect(g.start, g.corner, viewWidth);
  return (
    rect && {
      rect,
      corner: clampPoint(g.corner, viewWidth),
      pointer: g.screen,
    }
  );
}

/**
 * The box tool's drag gesture. The in-progress box is local state; the
 * walkthrough changes once, on release. Plain left button only: the caller
 * routes panning (middle button, Space) before calling these.
 */
export function useCanvasTools(input: CanvasToolsInput): CanvasTools {
  const tool = useEditor((s) => s.tool);
  const [draft, setDraft] = useState<BoxDraft | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const select = useSelectTool(input);
  const polygon = usePolygonTool(input);

  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
  });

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
        if (down && !canLockBox(g.start, g.corner, viewWidth, zoom)) return;
        if (down) g.lock = lockCorner(g.corner, g.screen);
        moveCorner(g, g.screen, down, latest.current);
        setDraft(draftOf(g, viewWidth));
      }),
    [],
  );

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (tool !== "box" || event.button !== 0 || gesture.current) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const { cameraRef, getViewport, screenPoint, viewWidth } = latest.current;
      const screen = screenPoint(event.clientX, event.clientY);
      const start = screenToView(cameraRef.current, getViewport(), screen);
      gesture.current = {
        id: event.pointerId,
        start,
        pressed: screen,
        moved: false,
        view: editorStore.getState().selectedView,
        screen,
        corner: start,
        lock: null,
      };
      setGestureActive(true);
      setDraft(draftOf(gesture.current, viewWidth));
    },
    [tool],
  );

  const onPointerMove = useCallback((event: PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    const { viewWidth, screenPoint } = latest.current;
    const screen = screenPoint(event.clientX, event.clientY);
    moveCorner(g, screen, event.shiftKey, latest.current);
    setDraft(draftOf(g, viewWidth));
  }, []);

  const onPointerUp = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const g = gesture.current;
      if (!g || g.id !== event.pointerId) return;
      const { viewWidth, cameraRef, screenPoint } = latest.current;
      const state = editorStore.getState();
      // Switching tool or view mid-drag drops the box.
      const stale = state.tool !== "box" || state.selectedView !== g.view;
      const zoom = cameraRef.current.zoom;
      const screen = screenPoint(event.clientX, event.clientY);
      const corner = moveCorner(g, screen, event.shiftKey, latest.current);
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
    [cancel],
  );

  const onPointerCancel = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (gesture.current?.id === event.pointerId) cancel();
    },
    [cancel],
  );

  const edgePointer = () => {
    const g = gesture.current;
    const { tool, selectedView } = editorStore.getState();
    return g?.moved && tool === "box" && selectedView === g.view
      ? g.screen
      : null;
  };
  const follow = () => {
    const g = gesture.current;
    if (!g) return;
    moveCorner(g, g.screen, g.lock !== null, latest.current);
    setDraft(draftOf(g, latest.current.viewWidth));
  };
  useEdgePan(
    [{ edgePointer, follow, delay: 0 }, select.edgePan, polygon.edgePan],
    input.getViewport,
    input.panBy,
    modalIsOpen,
  );

  // Each gesture starts only under its own tool; moves and releases go to
  // both, so a drag outlives a tool switch and then ends without an edit.
  return {
    // A gesture left over from a tool switch mid-drag is not shown.
    draft: tool === "box" ? draft : null,
    preview: tool === "select" ? select.preview : null,
    altPoint: tool === "select" ? select.altPoint : null,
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
    },
    onPointerUp(event) {
      onPointerUp(event);
      select.onPointerUp(event);
    },
    onPointerCancel(event) {
      onPointerCancel(event);
      select.onPointerCancel(event);
    },
    onPointerLeave: select.onPointerLeave,
  };
}
