import {
  useEffect,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import {
  movedWidth,
  sameWidth,
  widthAfterKey,
  type WidthLimits,
} from "../state/panel-width.js";
import { PANEL_IDS, type PanelName } from "./panel-ids.js";

const LABELS: Record<PanelName, string> = {
  pages: "Pages panel width",
  side: "Side panel width",
};

interface ResizeHandleProps {
  panel: PanelName;
  /** The panel's width in rem, as shown, or null before it is measured. */
  width: number | null;
  limits: WidthLimits;
  /** CSS pixels in one rem. */
  remPx: number;
  /** Measures the panel's width in rem right now. */
  measure(): number;
  /** Shows a width during a drag, or null to go back to the saved one. */
  onPreview(width: number | null): void;
  /** Saves a width, or null for the default. */
  onCommit(width: number | null): void;
}

/**
 * The inner edge of a panel: drag it, or focus it and use the arrow keys, Home
 * and End. A double click goes back to the default width, and Esc cancels a drag.
 *
 * A small window can show less than the saved width. A drag or key press that
 * changes nothing on screen saves nothing, so the saved width survives.
 */
export function ResizeHandle({
  panel,
  width,
  limits,
  remPx,
  measure,
  onPreview,
  onCommit,
}: ResizeHandleProps) {
  /** The drag under way. `width` stays null until the pointer moves. */
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
    width: number | null;
    /** Stops listening for Esc. */
    listener: AbortController;
  } | null>(null);

  useEffect(() => () => drag.current?.listener.abort(), []);

  function endDrag() {
    drag.current?.listener.abort();
    drag.current = null;
  }

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const listener = new AbortController();
    // Before anything else sees the key: Esc also drops an unfinished polygon.
    window.addEventListener(
      "keydown",
      (key) => {
        if (key.key !== "Escape") return;
        key.preventDefault();
        key.stopPropagation();
        endDrag();
        onPreview(null);
      },
      { capture: true, signal: listener.signal },
    );
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: measure(),
      width: null,
      listener,
    };
  }

  function onPointerMove(event: PointerEvent) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    const distance = (event.clientX - current.startX) / remPx;
    if (distance === 0 && current.width === null) return;
    current.width = movedWidth(panel, current.startWidth, distance, limits);
    onPreview(current.width);
  }

  function onPointerUp(event: PointerEvent) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    endDrag();
    if (current.width === null) return;
    if (sameWidth(current.width, current.startWidth)) onPreview(null);
    else onCommit(current.width);
  }

  /** Also fires after a normal release, when there is nothing left to do. */
  function onLostPointerCapture(event: PointerEvent) {
    if (drag.current?.pointerId !== event.pointerId) return;
    endDrag();
    onPreview(null);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || drag.current) return;
    const current = measure();
    const next = widthAfterKey(panel, event.key, current, limits);
    if (next === null) return;
    event.preventDefault();
    if (!sameWidth(next, current)) onCommit(next);
  }

  const px = (rem: number) => Math.round(rem * remPx);
  return (
    <div
      className={`resize-handle resize-handle-${panel}`}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={LABELS[panel]}
      aria-controls={PANEL_IDS[panel]}
      aria-valuemin={px(limits.min)}
      aria-valuemax={px(limits.max)}
      aria-valuenow={px(width ?? limits.min)}
      aria-valuetext={`${px(width ?? limits.min)} pixels`}
      // Leaves focus where it was, so space still pans the canvas after a drag.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onLostPointerCapture={onLostPointerCapture}
      onDoubleClick={() => onCommit(null)}
      onKeyDown={onKeyDown}
    />
  );
}
