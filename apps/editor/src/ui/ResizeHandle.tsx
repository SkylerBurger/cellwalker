import {
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import {
  draggedWidth,
  sameWidth,
  widthAfterKey,
  type WidthLimits,
} from "../state/panel-width.js";
import { focusPanelToggle, PANEL_IDS, type PanelName } from "./panel-ids.js";

const LABELS: Record<PanelName, string> = {
  pages: "Views panel width",
  side: "Side panel width",
};

interface ResizeHandleProps {
  panel: PanelName;
  /** Whether the panel is open. If not, the handle is a strip to drag it out. */
  open: boolean;
  /** The panel's width in rem, as shown, or null before it is measured. */
  width: number | null;
  limits: WidthLimits;
  /** CSS pixels in one rem. */
  remPx: number;
  /** Measures the panel's width in rem right now. */
  measure(): number;
  /** Shows the panel at a width during a drag, or collapses it if null. */
  onDrag(width: number | null): void;
  /** Goes back to the saved width, with the panel open or collapsed. */
  onReset(open: boolean): void;
  /** Saves a width, or null for the default. */
  onCommit(width: number | null): void;
}

/**
 * The inner edge of a panel: drag it, or focus it and use the arrow keys, Home
 * and End. A double click goes back to the default width, and Esc cancels a drag.
 *
 * Dragging it far enough in collapses the panel, and leaves a strip at the
 * window's edge to drag it out again. It has to stay the same element beside the
 * panel, not in it, or it would lose the pointer when the panel is hidden. The
 * strip is for the pointer only: the header button does the same from the keyboard.
 *
 * A small window can show less than the saved width. A drag or key press that
 * changes nothing on screen saves nothing, so the saved width survives.
 */
export function ResizeHandle({
  panel,
  open,
  width,
  limits,
  remPx,
  measure,
  onDrag,
  onReset,
  onCommit,
}: ResizeHandleProps) {
  const ref = useRef<HTMLDivElement>(null);
  /** The drag under way. */
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startOpen: boolean;
    startWidth: number;
    /** Null while collapsed, and undefined until the pointer moves. */
    width: number | null | undefined;
    /** Stops listening for Esc. */
    listener: AbortController;
  } | null>(null);

  useEffect(() => () => drag.current?.listener.abort(), []);

  // Don't leave focus on the strip. PanelToggle does this for the panel itself.
  // The strip keeps a tabIndex of -1, as without one the browser drops the focus
  // before this can move it.
  useLayoutEffect(() => {
    if (!open && document.activeElement === ref.current) {
      focusPanelToggle(panel);
    }
  }, [open, panel]);

  function endDrag() {
    drag.current?.listener.abort();
    drag.current = null;
  }

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const startOpen = open;
    const listener = new AbortController();
    // Before anything else sees the key: Esc also drops an unfinished polygon.
    window.addEventListener(
      "keydown",
      (key) => {
        if (key.key !== "Escape") return;
        key.preventDefault();
        key.stopPropagation();
        endDrag();
        onReset(startOpen);
      },
      { capture: true, signal: listener.signal },
    );
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startOpen,
      startWidth: open ? measure() : 0,
      width: undefined,
      listener,
    };
  }

  function onPointerMove(event: PointerEvent) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    const distance = (event.clientX - current.startX) / remPx;
    if (distance === 0 && current.width === undefined) return;
    current.width = draggedWidth(panel, current.startWidth, distance, limits);
    onDrag(current.width);
  }

  function onPointerUp(event: PointerEvent) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    endDrag();
    if (current.width === undefined) return;
    if (current.width === null) onReset(false);
    else if (sameWidth(current.width, current.startWidth)) onReset(true);
    else onCommit(current.width);
  }

  /** Also fires after a normal release, when there is nothing left to do. */
  function onLostPointerCapture(event: PointerEvent) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    endDrag();
    onReset(current.startOpen);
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
  const separator = {
    role: "separator",
    tabIndex: 0,
    "aria-orientation": "vertical",
    "aria-label": LABELS[panel],
    "aria-controls": PANEL_IDS[panel],
    "aria-valuemin": px(limits.min),
    "aria-valuemax": px(limits.max),
    "aria-valuenow": px(width ?? limits.min),
    "aria-valuetext": `${px(width ?? limits.min)} pixels`,
  } as const;
  return (
    <div
      ref={ref}
      className={`resize-handle resize-handle-${panel}${open ? "" : " resize-handle-collapsed"}`}
      {...(open ? separator : { "aria-hidden": true, tabIndex: -1 })}
      // Leaves focus where it was, so space still pans the canvas after a drag.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onLostPointerCapture={onLostPointerCapture}
      onDoubleClick={open ? () => onCommit(null) : undefined}
      onKeyDown={open ? onKeyDown : undefined}
    />
  );
}
