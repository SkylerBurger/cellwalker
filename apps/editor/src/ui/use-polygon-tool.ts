import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { PolygonShape } from "@panelwalker/format";
import type { Point } from "@panelwalker/geometry";
import { lineTo, type LineLock } from "../canvas/axis-lock.js";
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
import type { EdgePanSource } from "./use-edge-pan.js";
import { CANVAS_ID } from "./canvas-focus.js";
import { isInCellList } from "./cell-list-target.js";
import { modalIsOpen } from "./modal-state.js";
import { setPolygonDraft } from "./polygon-draft-state.js";
import { listenForShift } from "./shift-key.js";

/**
 * How long the pointer must stay at the canvas's edge before a drawing pans.
 * No button is held, so it may only be on its way to a panel.
 */
const EDGE_PAN_DELAY_MS = 150;

interface Draft {
  /** The view the points were placed in, by identity, since views can move. */
  view: object | undefined;
  points: Point[];
}

/** Where the next point is aimed. */
interface Aim {
  /** The pointer, screen px: panning moves the view under it. */
  pointer: Point;
  /**
   * Set while Shift is held: the next point lines up with the last one. Only
   * the pointer or Shift changes the direction, never panning.
   */
  lock: LineLock | null;
}

export interface PolygonDraft extends Aim {
  points: readonly Point[];
}

export interface PolygonTool {
  /** The polygon being drawn, or null. */
  draft: PolygonDraft | null;
  /** Whether a draft with points exists (so Backspace belongs to it). */
  hasDraft: boolean;
  /** Removes the last point; true if a draft existed. */
  undoPoint(): boolean;
  /** Lets the drawing pan the canvas at its edge. */
  edgePan: EdgePanSource;
  onPointerDown(event: PointerEvent<HTMLElement>): void;
}

/** The selected view, as `Draft.view` holds it. */
const selectedIdentity = () => {
  const { walkthrough, selectedView } = editorStore.getState();
  return viewIdentity(walkthrough?.views[selectedView]);
};

/**
 * The polygon tool: each click adds a point, a click on the first point
 * or Enter closes the shape. The draft is local state; the walkthrough changes once,
 * on close. The draft is dropped when the tool, the view or the view's pages
 * change, but not when its cells or settings are edited, the view moves or a save
 * renames its pages.
 */
export function usePolygonTool(input: CanvasToolsInput): PolygonTool {
  const tool = useEditor((s) => s.tool);
  // The same while the view moves, when its cells or settings are edited, and
  // when a save renames its pages.
  const view = useEditor((s) =>
    viewIdentity(s.walkthrough?.views[s.selectedView]),
  );
  const [storedDraft, setStored] = useState<Draft | null>(null);
  const [aim, setAimState] = useState<Aim | null>(null);
  const aimRef = useRef(aim);
  const setAim = useCallback((next: Aim) => {
    aimRef.current = next;
    setAimState(next);
  }, []);
  /**
   * Whether the pointer may pan at the edge. A press outside the canvas, a pan
   * by hand or leaving the window ends that until it is over the canvas again.
   */
  const mayPan = useRef(false);

  // Drop the draft when the tool, the view or its pages change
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

  const viewPoint = useCallback((screen: Point): Point => {
    const { cameraRef, getViewport } = latest.current;
    return screenToView(cameraRef.current, getViewport(), screen);
  }, []);

  /** The Shift direction for a pointer at `screen`, going by where it is now. */
  const lockAt = useCallback(
    (
      points: readonly Point[] | undefined,
      screen: Point,
      shift: boolean,
    ): LineLock | null => {
      if (!shift) return null;
      const last = points?.[points.length - 1];
      return last ? lineTo(last, viewPoint(screen)) : "undecided";
    },
    [viewPoint],
  );

  useEffect(
    () =>
      listenForShift((down) => {
        const pointer = aimRef.current?.pointer;
        if (!pointer) return;
        setAim({
          pointer,
          lock: lockAt(draftRef.current?.points, pointer, down),
        });
      }),
    [lockAt, setAim],
  );

  // While drawing, follow the pointer outside the canvas too. Capturing, so
  // that this is up to date before anything else sees the event.
  useEffect(() => {
    const stopPan = () => {
      mayPan.current = false;
    };
    const onMove = (event: globalThis.PointerEvent) => {
      if (!draftRef.current) return;
      if (modalIsOpen()) return stopPan();
      const pointer = latest.current.screenPoint(event.clientX, event.clientY);
      // By element, not position: a menu can lie over the canvas.
      const inside =
        event.target instanceof Element &&
        event.target.closest(`#${CANVAS_ID}`) !== null;
      const pressed = event.buttons !== 0;
      if (inside && !pressed) mayPan.current = true;
      // Busy elsewhere: leave the line where it was.
      if (!inside && !pressed && !mayPan.current) return;
      setAim({
        pointer,
        lock: lockAt(draftRef.current.points, pointer, event.shiftKey),
      });
    };
    const onOut = (event: globalThis.PointerEvent) => {
      if (event.relatedTarget === null) stopPan(); // Left the window.
    };
    window.addEventListener("pointermove", onMove, true);
    // The tool's own press, handled after this, allows it again.
    window.addEventListener("pointerdown", stopPan, true);
    window.addEventListener("pointerout", onOut, true);
    window.addEventListener("blur", stopPan);
    return () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerdown", stopPan, true);
      window.removeEventListener("pointerout", onOut, true);
      window.removeEventListener("blur", stopPan);
    };
  }, [lockAt, setAim]);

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
      const { viewWidth, cameraRef, screenPoint } = latest.current;
      const zoom = cameraRef.current.zoom;
      const view = selectedIdentity();
      const current = draftRef.current;
      const points = current && current.view === view ? current.points : [];
      const pointer = screenPoint(event.clientX, event.clientY);
      const old = aimRef.current;
      // Click where the line is shown: panning may have changed which
      // direction the pointer is further along.
      const lock =
        event.shiftKey &&
        old?.lock &&
        old.pointer[0] === pointer[0] &&
        old.pointer[1] === pointer[1]
          ? old.lock
          : lockAt(points, pointer, event.shiftKey);
      const result = polygonClick(
        points,
        viewPoint(pointer),
        viewWidth,
        viewUnits(CLOSE_PX, zoom),
        viewUnits(1, zoom),
        lock,
      );
      mayPan.current = true;
      // The next point's direction is still to be picked.
      setAim({
        pointer,
        lock: lock && result.kind === "add" ? "undecided" : lock,
      });
      if (result.kind === "add") {
        setStored({ view, points: result.points });
      } else if (result.kind === "close") {
        finish(result.shape);
      }
    },
    [viewPoint, lockAt, setAim, finish],
  );

  const undoPoint = useCallback(() => {
    const current = draftRef.current;
    if (!current) return false;
    const points = current.points.slice(0, -1);
    setStored(points.length > 0 ? { ...current, points } : null);
    const old = aimRef.current;
    if (old?.lock) {
      setAim({ ...old, lock: lockAt(points, old.pointer, true) });
    }
    return true;
  }, [lockAt, setAim]);

  // Publish the draft for the shortcuts and the button bar. This runs after every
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

  const edgePointer = () =>
    draftRef.current && mayPan.current
      ? (aimRef.current?.pointer ?? null)
      : null;

  return {
    draft: draft && aim ? { points: draft.points, ...aim } : null,
    hasDraft: draft !== null,
    undoPoint,
    // The line is drawn from the pointer's screen position: nothing to redo.
    edgePan: { edgePointer, follow: () => {}, delay: EDGE_PAN_DELAY_MS },
    onPointerDown,
  };
}
