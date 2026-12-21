import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { RectShape } from "@cellwalker/format";
import type { Camera, Point, Viewport } from "@cellwalker/geometry";
import { screenToView } from "../canvas/camera.js";
import { draftRect, finalRect } from "../canvas/tools.js";
import { addCell } from "../model/cells.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { usePolygonTool, type PolygonPreview } from "./use-polygon-tool.js";
import { useSelectTool, type SelectPreview } from "./use-select-tool.js";
import { isInCellList } from "./cell-list-target.js";
import { setGestureActive } from "./gesture-state.js";
import { modalIsOpen } from "./modal-state.js";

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
      if (event.key === "Escape" && gesture.current) cancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancel]);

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
      setDraft(draftRect(g.start, viewPoint(event), latest.current.viewWidth));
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
      const rect = finalRect(
        g.start,
        viewPoint(event),
        viewWidth,
        cameraRef.current.zoom,
      );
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
