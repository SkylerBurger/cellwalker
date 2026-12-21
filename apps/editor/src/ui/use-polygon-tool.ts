import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { Point } from "@cellwalker/geometry";
import { screenToView } from "../canvas/camera.js";
import { CLOSE_PX, polygonClick } from "../canvas/polygon-draft.js";
import { viewUnits } from "../canvas/tools.js";
import { addCell } from "../model/cells.js";
import { editorStore, useEditor } from "../state/app-store.js";
import type { CanvasToolsInput } from "./use-canvas-tools.js";
import { isInCellList } from "./cell-list-target.js";
import { modalIsOpen } from "./modal-state.js";

interface Draft {
  /** The view the points were placed in. */
  view: number;
  points: Point[];
}

export interface PolygonPreview {
  points: readonly Point[];
  /** The pointer in view coordinates, or null before it has moved. */
  hover: Point | null;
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

/**
 * The polygon tool: each click adds a point, a click on the first point
 * closes the shape. The draft is local state; the walkthrough changes once,
 * on close. The draft is dropped when the tool, view, view contents or book change.
 */
export function usePolygonTool(input: CanvasToolsInput): PolygonTool {
  const tool = useEditor((s) => s.tool);
  const selectedView = useEditor((s) => s.selectedView);
  const book = useEditor((s) => s.book);
  const viewObject = useEditor((s) => s.walkthrough?.views[s.selectedView]);
  const [storedDraft, setStored] = useState<Draft | null>(null);
  const [hover, setHover] = useState<Point | null>(null);

  // Drop the draft when the tool, view, view contents or book change
  // (adjusting state during render, not in an effect).
  const [keys, setKeys] = useState({ tool, selectedView, viewObject, book });
  let stored = storedDraft;
  if (
    keys.tool !== tool ||
    keys.selectedView !== selectedView ||
    keys.viewObject !== viewObject ||
    keys.book !== book
  ) {
    setKeys({ tool, selectedView, viewObject, book });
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

  // Escape cancels the draft.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (modalIsOpen()) return;
      if (isInCellList(event.target)) return;
      if (event.key === "Escape" && draftRef.current) setStored(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const state = editorStore.getState();
      if (state.tool !== "polygon" || event.button !== 0) return;
      event.preventDefault();
      const { viewWidth, cameraRef } = latest.current;
      const zoom = cameraRef.current.zoom;
      const view = state.selectedView;
      const current = draftRef.current;
      const points = current && current.view === view ? current.points : [];
      const p = viewPoint(event);
      const result = polygonClick(
        points,
        p,
        viewWidth,
        viewUnits(CLOSE_PX, zoom),
        viewUnits(1, zoom),
      );
      setHover(p);
      if (result.kind === "add") {
        setStored({ view, points: result.points });
      } else if (result.kind === "close") {
        setStored(null);
        const { walkthrough, applyEdit } = state;
        const cell = walkthrough?.views[view]?.cells.length;
        if (!walkthrough || cell === undefined) return;
        applyEdit(addCell(walkthrough, view, result.shape), {
          selectCell: cell,
        });
      }
    },
    [viewPoint],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (!draftRef.current) return;
      setHover(viewPoint(event));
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

  return {
    draft: draft ? { points: draft.points, hover } : null,
    hasDraft: draft !== null,
    undoPoint,
    onPointerDown,
    onPointerMove,
  };
}
