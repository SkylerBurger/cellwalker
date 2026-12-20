import type { ReadingDirection } from "@cellwalker/format";
import { classifyGesture } from "./gesture.js";
import { isZoomed, visibleArea, type ViewportLike } from "./visible-area.js";
import {
  DEFAULT_TAP_ZONES,
  tapActionAt,
  type TapAction,
  type TapZone,
} from "./tap-zones.js";

/** The part of a `Reader` that input drives. */
export interface InputTarget {
  next(): void;
  prev(): void;
  readonly readingDirection: ReadingDirection;
}

export interface InputOptions {
  /** Where taps go. Fixed while attached: detach and attach again to change. */
  tapZones?: readonly TapZone[];
  /** Called when a tap lands in a "menu" zone. */
  onMenu?: () => void;
  /** Where arrow keys are heard. Default: the element's document. */
  keyTarget?: EventTarget;
}

/**
 * Keeps the browser delivering horizontal moves to us while it still scrolls
 * vertically and zooms; without it a horizontal swipe is claimed for panning
 * and ends in `pointercancel`.
 */
const TOUCH_ACTION = "pan-y pinch-zoom";
/** Zoomed in, the browser must also pan sideways; swipes are off then. */
const TOUCH_ACTION_ZOOMED = "pan-x pan-y pinch-zoom";

/** What attaching needs from `VisualViewport`. */
type ViewportSource = ViewportLike & EventTarget;

/** Gestures that start on these belong to the control, not the page. */
const INTERACTIVE =
  'a, button, input, select, textarea, label, [contenteditable]:not([contenteditable="false"])';
/** Typing here must not turn pages. */
const EDITABLE =
  'input, select, textarea, [contenteditable]:not([contenteditable="false"])';

interface Gesture {
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  startTime: number;
  /** The page zoom when the pointer went down. */
  startScale: number;
  /** Where the pointer went down, as fractions of the visible element. */
  fractionX: number;
  fractionY: number;
}

function closest(target: EventTarget | null, selector: string): boolean {
  const element = target as { closest?: (s: string) => unknown } | null;
  return typeof element?.closest === "function"
    ? element.closest(selector) !== null
    : false;
}

/**
 * Connects tap zones, arrow keys and swipes on `element` to `reader`. Returns
 * a function that undoes it; calling that again does nothing.
 *
 * Gestures use pointer events. The reading direction is read at each gesture,
 * so a book that changes direction needs no re-attaching.
 *
 * A touch tap that acts (moves, or opens the menu through `onMenu`) produces
 * no `click` on the element: the browser's compatibility click would land on
 * whatever the tap just opened. Taps in no zone, swipes and pans keep theirs.
 */
export function attachInput(
  element: HTMLElement,
  reader: InputTarget,
  options: InputOptions = {},
): () => void {
  const zones = options.tapZones ?? DEFAULT_TAP_ZONES;
  const document = element.ownerDocument;
  const keyTarget: EventTarget = options.keyTarget ?? document;

  // Missing in some environments; then the page is treated as unzoomed.
  const viewport = (document.defaultView?.visualViewport ??
    null) as ViewportSource | null;
  const zoomNow = (): number =>
    viewport !== null && isZoomed(viewport) ? viewport.scale : 1;

  const previousTouchAction = element.style.touchAction;
  const updateTouchAction = (): void => {
    element.style.touchAction =
      zoomNow() > 1 ? TOUCH_ACTION_ZOOMED : TOUCH_ACTION;
  };
  updateTouchAction();
  viewport?.addEventListener("resize", updateTouchAction);

  let gesture: Gesture | null = null;
  /** The touch tap that just ended acted; its compatibility click is unwanted. */
  let tapActed = false;

  const perform = (action: TapAction): void => {
    if (action === "next") reader.next();
    else if (action === "previous") reader.prev();
    else options.onMenu?.();
  };

  const onKeyDown = (raw: Event): void => {
    const event = raw as KeyboardEvent;
    if (event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const target = event.target as { isContentEditable?: boolean } | null;
    if (target?.isContentEditable || closest(event.target, EDITABLE)) return;

    event.preventDefault();
    // One press, one move; the preventDefault above still stops scrolling.
    if (event.repeat) return;
    const forward =
      (event.key === "ArrowRight") === (reader.readingDirection === "ltr");
    if (forward) reader.next();
    else reader.prev();
  };

  const onPointerDown = (raw: Event): void => {
    const event = raw as PointerEvent;
    if (!event.isPrimary) {
      // A second pointer (pinch) cancels until a new primary pointer goes down.
      gesture = null;
      return;
    }
    // A new primary pointer always starts fresh, even if the last one was lost.
    gesture = null;
    tapActed = false;
    if (event.button !== 0 || event.defaultPrevented) return;
    if (closest(event.target, INTERACTIVE)) return;
    const rect = visibleArea(element.getBoundingClientRect(), viewport);
    if (rect === null) return;
    gesture = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      startTime: event.timeStamp,
      startScale: zoomNow(),
      fractionX: (event.clientX - rect.left) / rect.width,
      fractionY: (event.clientY - rect.top) / rect.height,
    };
  };

  // Another pointer going down anywhere on the page also cancels a pinch.
  const onDocumentPointerDown = (raw: Event): void => {
    tapActed = false;
    if (!(raw as PointerEvent).isPrimary) gesture = null;
  };

  const onPointerUp = (raw: Event): void => {
    const event = raw as PointerEvent;
    const current = gesture;
    if (current === null || !event.isPrimary) return;
    if (event.pointerId !== current.pointerId) return;
    gesture = null;

    const kind = classifyGesture(
      event.clientX - current.startX,
      event.clientY - current.startY,
      event.timeStamp - current.startTime,
      current.pointerType,
      // A gesture that starts or ends zoomed counts as zoomed.
      Math.max(current.startScale, zoomNow()),
    );
    if (kind === null) return;
    const direction = reader.readingDirection;
    if (kind === "tap") {
      const action = tapActionAt(
        zones,
        current.fractionX,
        current.fractionY,
        direction,
      );
      if (action !== null) {
        tapActed =
          current.pointerType === "touch" &&
          (action !== "menu" || options.onMenu !== undefined);
        perform(action);
      }
      return;
    }
    // Swiping left pulls the next page in, as in a left-to-right book.
    const forward = (kind === "swipe-left") === (direction === "ltr");
    perform(forward ? "next" : "previous");
  };

  const onPointerCancel = (raw: Event): void => {
    const event = raw as PointerEvent;
    if (gesture !== null && event.pointerId === gesture.pointerId) {
      gesture = null;
    } else if (!event.isPrimary) {
      gesture = null;
    }
  };

  // The browser sends a `click` after a touch tap, to whatever is under the
  // finger by then: a menu that the tap opened would receive it. Cancelling
  // `touchend` stops it.
  const onTouchEnd = (raw: Event): void => {
    if (!tapActed) return;
    tapActed = false;
    if (raw.cancelable) raw.preventDefault();
  };

  keyTarget.addEventListener("keydown", onKeyDown);
  element.addEventListener("touchend", onTouchEnd, { passive: false });
  element.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("pointerdown", onDocumentPointerDown);
  document.addEventListener("pointerup", onPointerUp);
  document.addEventListener("pointercancel", onPointerCancel);

  let attached = true;
  return () => {
    if (!attached) return;
    attached = false;
    gesture = null;
    tapActed = false;
    keyTarget.removeEventListener("keydown", onKeyDown);
    element.removeEventListener("touchend", onTouchEnd);
    element.removeEventListener("pointerdown", onPointerDown);
    document.removeEventListener("pointerdown", onDocumentPointerDown);
    document.removeEventListener("pointerup", onPointerUp);
    document.removeEventListener("pointercancel", onPointerCancel);
    viewport?.removeEventListener("resize", updateTouchAction);
    element.style.touchAction = previousTouchAction;
  };
}
