import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { PolygonShape } from "@cellwalker/format";
import type { Point } from "@cellwalker/geometry";
import { screenToView } from "../canvas/camera.js";
import {
  CLOSE_PX,
  closedPolygon,
  polygonClick,
} from "../canvas/polygon-draft.js";
import { canClose } from "../canvas/shape-edit.js";
import { viewUnits } from "../canvas/tools.js";
import { addCell } from "../model/cells.js";
import { viewIdentity } from "../model/view-identity.js";
import { editorStore, useEditor } from "../state/app-store.js";
import type { CanvasToolsInput } from "./use-canvas-tools.js";
import { isInCellList } from "./cell-list-target.js";
import { modalIsOpen } from "./modal-state.js";
import { setPolygonDraft } from "./polygon-draft-state.js";
import { listenForShift } from "./shift-key.js";

interface Draft {
  /** The view the points were placed in, by identity, since views can move. */
  view: object | undefined;
  points: Point[];
}

export interface PolygonPreview {
  points: readonly Point[];
  /** The pointer in view coordinates, or null before it has moved. */
  hover: Point | null;
  /** Shift is held: the next point lines up with the last one. */
  lock: boolean;
}

export interface PolygonTool {
  /** The polygon being drawn, or null. */
  draft: PolygonPreview | null;
  /** Whether a draft with points exists (so Backspace belongs to it). */
  hasDraft: boolean;
  /** Removes the last point; true if a draft existed. */
  undoPoint(): boolean;
  onPointerDown(event: PointerEvent<HTMLElement>): void;
  onPointerMove(event: PointerEvent<HTMLElement>): void;
}

/** The selected view, as `Draft.view` holds it. */
const selectedIdentity = () => {
  const { walkthrough, selectedView } = editorStore.getState();
  return viewIdentity(walkthrough?.views[selectedView]);
};

/**
 * The polygon tool: each click adds a point, a click on the first point
 * or Enter closes the shape. The draft is local state; the walkthrough changes once,
 * on close. The draft is dropped when the tool, view or view contents change, but
 * not when the view moves or a save renames its pages.
 */
export function usePolygonTool(input: CanvasToolsInput): PolygonTool {
  const tool = useEditor((s) => s.tool);
  // The same while the view moves, and when a save renames its pages.
  const view = useEditor((s) =>
    viewIdentity(s.walkthrough?.views[s.selectedView]),
  );
  const [storedDraft, setStored] = useState<Draft | null>(null);
  const [hover, setHover] = useState<Point | null>(null);
  const [lock, setLock] = useState(false);
  useEffect(() => listenForShift(setLock), []);

  // Drop the draft when the tool, view or view contents change
  // (adjusting state during render, not in an effect).
  const [keys, setKeys] = useState({ tool, view });
  let stored = storedDraft;
  if (keys.tool !== tool || keys.view !== view) {
    setKeys({ tool, view });
    setStored(null);
    stored = null;
  }
  const draft = stored;

  const latest = useRef(input);
  const draftRef = useRef(draft);
  useEffect(() => {
    latest.current = input;
    draftRef.current = draft;
  });

  const viewPoint = useCallback((event: PointerEvent<HTMLElement>): Point => {
    const { cameraRef, getViewport, screenPoint } = latest.current;
    return screenToView(
      cameraRef.current,
      getViewport(),
      screenPoint(event.clientX, event.clientY),
    );
  }, []);

  const cancel = useCallback(() => setStored(null), []);

  // Escape cancels the draft.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (modalIsOpen()) return;
      if (isInCellList(event.target)) return;
      // Already used, to cancel a reorder drag (which loses the focus).
      if (event.defaultPrevented) return;
      if (event.key === "Escape" && draftRef.current) cancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancel]);

  /** Ends the draft and adds the finished shape as a cell, in one edit. */
  const finish = useCallback((shape: PolygonShape) => {
    const {
      status,
      walkthrough,
      selectedView: view,
      applyEdit,
    } = editorStore.getState();
    // The edit would be ignored, so keep the draft: the load may fail.
    if (status === "loading") return;
    setStored(null);
    const cell = walkthrough?.views[view]?.cells.length;
    if (!walkthrough || cell === undefined) return;
    applyEdit(addCell(walkthrough, view, shape), { selectCell: cell });
  }, []);

  const close = useCallback(() => {
    const current = draftRef.current;
    if (!current || current.view !== selectedIdentity()) return;
    const zoom = latest.current.cameraRef.current.zoom;
    const shape = closedPolygon(current.points, viewUnits(1, zoom));
    if (shape) finish(shape);
  }, [finish]);

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const state = editorStore.getState();
      if (state.tool !== "polygon" || event.button !== 0) return;
      event.preventDefault();
      const { viewWidth, cameraRef } = latest.current;
      const zoom = cameraRef.current.zoom;
      const view = selectedIdentity();
      const current = draftRef.current;
      const points = current && current.view === view ? current.points : [];
      const p = viewPoint(event);
      const result = polygonClick(
        points,
        p,
        viewWidth,
        viewUnits(CLOSE_PX, zoom),
        viewUnits(1, zoom),
        event.shiftKey,
      );
      setHover(p);
      setLock(event.shiftKey);
      if (result.kind === "add") {
        setStored({ view, points: result.points });
      } else if (result.kind === "close") {
        finish(result.shape);
      }
    },
    [viewPoint, finish],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (!draftRef.current) return;
      setHover(viewPoint(event));
      setLock(event.shiftKey);
    },
    [viewPoint],
  );

  const undoPoint = useCallback(() => {
    const current = draftRef.current;
    if (!current) return false;
    setStored(
      current.points.length > 1
        ? { ...current, points: current.points.slice(0, -1) }
        : null,
    );
    return true;
  }, []);

  // Publish the draft for the shortcuts and the header. This runs after every
  // render because zooming can change whether the shape can close.
  useEffect(() => {
    if (!draft) return setPolygonDraft(null);
    const eps = viewUnits(1, latest.current.cameraRef.current.zoom);
    setPolygonDraft({
      canClose: canClose(draft.points, eps),
      undoPoint,
      close,
      cancel,
    });
  });
  useEffect(() => () => setPolygonDraft(null), []);

  return {
    draft: draft ? { points: draft.points, hover, lock } : null,
    hasDraft: draft !== null,
    undoPoint,
    onPointerDown,
    onPointerMove,
  };
}
