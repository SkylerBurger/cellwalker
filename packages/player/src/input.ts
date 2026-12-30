import type { ReadingDirection } from "@panelwalker/format";
import { classifyGesture, exceedsTapSlop } from "./gesture.js";
import { wheelZoomFactor } from "./zoom.js";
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
  /** The comic's zoom; 1 is at fit. */
  readonly zoom: number;
  /** Zooms about a point (CSS px from the canvas top-left) by `factor`. */
  zoomAt(x: number, y: number, factor: number): void;
  /** Moves the content by CSS px; it follows the finger. */
  panBy(dx: number, dy: number): void;
  /** Re-plans for detail; called once when a zoom or pan gesture ends. */
  settleZoom(): void;
  /** Whether a double-tap at this point (CSS px from the top-left) would act. */
  doubleTapTarget?(x: number, y: number): boolean;
  /** Performs a double-tap there; whether it acted. */
  doubleTapAt?(x: number, y: number): boolean;
}

/** Gives the tap zones to use for a book read in `direction`. */
export type TapZoneSource = (direction: ReadingDirection) => readonly TapZone[];

export interface InputOptions {
  /**
   * Where taps go. A list is fixed while attached. A function is asked at every
   * tap, so the layout can change at any time and differ by reading direction.
   * Its zones are described for a left-to-right book too, and still mirrored.
   */
  tapZones?: readonly TapZone[] | TapZoneSource;
  /** Called when a tap lands in a "menu" zone. */
  onMenu?: () => void;
  /** Where arrow keys are heard. Default: the element's document. */
  keyTarget?: EventTarget;
  /**
   * Double-tap needs each tap over `doubleTapTarget` to wait `delay` ms for a
   * second one. Default: on, 250 ms. Off, or a delay of 0, acts at once.
   */
  doubleTap?: { enabled?: boolean; delay?: number };
}

/**
 * The comic takes every touch gesture itself (pinch, pan, swipe), so the
 * browser must claim none while the page is at normal zoom. Nothing here
 * scrolls: the player fills the screen.
 */
const TOUCH_ACTION = "none";
/**
 * The page is browser-zoomed: the browser pans it and may pinch it back out.
 * Swipes and comic zoom are off then.
 */
const TOUCH_ACTION_ZOOMED = "pan-x pan-y pinch-zoom";
/** The wheel has been still this long (ms): the zoom is settled. */
const WHEEL_SETTLE_MS = 150;
/** A second tap this far (CSS px) from the first still makes a double-tap. */
export const DOUBLE_TAP_MAX_DISTANCE = 30;
/** A second tap within this long (ms) makes a double-tap. */
export const DOUBLE_TAP_DELAY = 250;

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

/** A tap waiting to see whether a second one follows. */
interface HeldTap {
  action: TapAction | null;
  /** Client px, and CSS px from the element's top-left. */
  cx: number;
  cy: number;
  x: number;
  y: number;
}

interface Point {
  x: number;
  y: number;
}

function closest(target: EventTarget | null, selector: string): boolean {
  const element = target as { closest?: (s: string) => unknown } | null;
  return typeof element?.closest === "function"
    ? element.closest(selector) !== null
    : false;
}

/**
 * Connects tap zones, arrow keys, swipes, pinch, drag and wheel on `element`
 * to `reader`. Returns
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
  const doubleTapDelay =
    options.doubleTap?.enabled === false
      ? 0
      : (options.doubleTap?.delay ?? DOUBLE_TAP_DELAY);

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
  /** Pointers that are down on the element, with their last positions. */
  const pointers = new Map<number, Point>();
  /**
   * Set once the gesture is a pinch or a pan: it never taps or swipes, and
   * settles the zoom when the last pointer goes.
   */
  let transform: "pinch" | "pan" | null = null;
  /** Pinch: the previous distance between the two pointers. */
  let lastDistance = 0;
  /** Pinch and pan: the previous midpoint, or position, in client px. */
  let lastCenter: Point = { x: 0, y: 0 };
  let wheelTimer: ReturnType<typeof setTimeout> | undefined;
  /** The touch tap that just ended acted; its compatibility click is unwanted. */
  let tapActed = false;
  let held: HeldTap | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  /** A gesture that may be the second tap is down. */
  let awaiting = false;

  const settle = (): void => {
    if (transform === null) return;
    transform = null;
    reader.settleZoom();
  };

  /** Midpoint and distance of the two tracked pointers. */
  const pinchState = (): { center: Point; distance: number } => {
    const [a, b] = [...pointers.values()] as [Point, Point];
    return {
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      distance: Math.hypot(a.x - b.x, a.y - b.y),
    };
  };

  const perform = (action: TapAction): void => {
    if (action === "next") reader.next();
    else if (action === "previous") reader.prev();
    else options.onMenu?.();
  };

  /** Performs the held tap's action now, if there is one. */
  const flush = (): void => {
    clearTimeout(holdTimer);
    holdTimer = undefined;
    awaiting = false;
    const tap = held;
    held = null;
    if (tap?.action) perform(tap.action);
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
    flush();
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
      // A second finger on the element starts a pinch; the page itself must
      // not be browser-zoomed, or the browser takes the pinch.
      gesture = null;
      flush();
      if (pointers.size === 1 && transform !== "pinch" && zoomNow() <= 1) {
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        transform = "pinch";
        const state = pinchState();
        lastDistance = state.distance;
        lastCenter = state.center;
      }
      return;
    }
    // A new primary pointer always starts fresh, even if the last one was lost.
    gesture = null;
    tapActed = false;
    // A lost second gesture never ended: its held tap is due.
    if (awaiting) flush();
    settle();
    pointers.clear();
    const rect = visibleArea(element.getBoundingClientRect(), viewport);
    if (
      event.button !== 0 ||
      event.defaultPrevented ||
      closest(event.target, INTERACTIVE) ||
      rect === null
    ) {
      flush();
      return;
    }
    if (held !== null) {
      // This may be the second tap: wait for it to end.
      clearTimeout(holdTimer);
      holdTimer = undefined;
      awaiting = true;
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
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

  // Another pointer going down anywhere on the page also cancels a swipe.
  const onDocumentPointerDown = (raw: Event): void => {
    tapActed = false;
    if (!(raw as PointerEvent).isPrimary) gesture = null;
  };

  const onPointerMove = (raw: Event): void => {
    const event = raw as PointerEvent;
    const previous = pointers.get(event.pointerId);
    if (previous === undefined) return;
    const now = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, now);

    if (transform === "pinch") {
      const rect = element.getBoundingClientRect();
      const { center, distance } = pinchState();
      // Zoom about the previous midpoint, then follow the midpoint's move: the
      // content that was under the fingers stays exactly under them.
      if (lastDistance > 0 && distance > 0) {
        reader.zoomAt(
          lastCenter.x - rect.left,
          lastCenter.y - rect.top,
          distance / lastDistance,
        );
      }
      reader.panBy(center.x - lastCenter.x, center.y - lastCenter.y);
      lastDistance = distance;
      lastCenter = center;
      return;
    }
    if (transform === "pan") {
      reader.panBy(now.x - lastCenter.x, now.y - lastCenter.y);
      lastCenter = now;
      return;
    }
    const current = gesture;
    if (current === null || event.pointerId !== current.pointerId) return;
    // Zoomed in, a drag past the tap slop pans (any pointer, mouse included).
    if (
      reader.zoom > 1 &&
      exceedsTapSlop(now.x - current.startX, now.y - current.startY, zoomNow())
    ) {
      gesture = null;
      flush();
      transform = "pan";
      reader.panBy(now.x - current.startX, now.y - current.startY);
      lastCenter = now;
    }
  };

  const onPointerUp = (raw: Event): void => {
    const event = raw as PointerEvent;
    if (pointers.delete(event.pointerId) && transform !== null) {
      if (pointers.size === 0) {
        gesture = null;
        settle();
      } else if (transform === "pinch") {
        // One finger is left: carry on as a pan with it.
        transform = "pan";
        lastCenter = [...pointers.values()][0] as Point;
      }
      return;
    }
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
    const first = held;
    const touch = current.pointerType === "touch";
    if (first !== null) {
      // The second gesture ended: a near tap is a double-tap, else the held
      // tap acts first and this gesture goes on as usual.
      const near =
        kind === "tap" &&
        Math.hypot(event.clientX - first.cx, event.clientY - first.cy) *
          zoomNow() <=
          DOUBLE_TAP_MAX_DISTANCE;
      if (near && reader.doubleTapAt?.(first.x, first.y)) {
        held = null;
        flush();
        tapActed = touch;
        return;
      }
      flush();
    }
    if (kind === null) return;
    const direction = reader.readingDirection;
    if (kind === "tap") {
      const action = tapActionAt(
        typeof zones === "function" ? zones(direction) : zones,
        current.fractionX,
        current.fractionY,
        direction,
      );
      if (action !== null) {
        tapActed = touch && (action !== "menu" || options.onMenu !== undefined);
      }
      const rect = element.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      if (
        doubleTapDelay > 0 &&
        reader.doubleTapAt !== undefined &&
        reader.doubleTapTarget?.(x, y)
      ) {
        held = { action, cx: event.clientX, cy: event.clientY, x, y };
        holdTimer = setTimeout(flush, doubleTapDelay);
      } else if (action !== null) {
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
    if (pointers.delete(event.pointerId) && transform !== null) {
      // The browser took the gesture: end all of it, once.
      pointers.clear();
      gesture = null;
      settle();
      flush();
      return;
    }
    if (gesture !== null && event.pointerId === gesture.pointerId) {
      gesture = null;
      flush();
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

  const onWheel = (raw: Event): void => {
    const event = raw as WheelEvent;
    // Browser-zoomed: leave the wheel to the browser, as for pinch.
    if (zoomNow() > 1) return;
    event.preventDefault();
    flush();
    const rect = element.getBoundingClientRect();
    reader.zoomAt(
      event.clientX - rect.left,
      event.clientY - rect.top,
      wheelZoomFactor(event.deltaY, event.deltaMode),
    );
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      wheelTimer = undefined;
      reader.settleZoom();
    }, WHEEL_SETTLE_MS);
  };

  keyTarget.addEventListener("keydown", onKeyDown);
  element.addEventListener("wheel", onWheel, { passive: false });
  element.addEventListener("touchend", onTouchEnd, { passive: false });
  element.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("pointerdown", onDocumentPointerDown);
  document.addEventListener("pointermove", onPointerMove);
  document.addEventListener("pointerup", onPointerUp);
  document.addEventListener("pointercancel", onPointerCancel);

  let attached = true;
  return () => {
    if (!attached) return;
    attached = false;
    gesture = null;
    transform = null;
    pointers.clear();
    clearTimeout(wheelTimer);
    wheelTimer = undefined;
    tapActed = false;
    clearTimeout(holdTimer);
    holdTimer = undefined;
    held = null;
    awaiting = false;
    keyTarget.removeEventListener("keydown", onKeyDown);
    element.removeEventListener("touchend", onTouchEnd);
    element.removeEventListener("wheel", onWheel);
    element.removeEventListener("pointerdown", onPointerDown);
    document.removeEventListener("pointerdown", onDocumentPointerDown);
    document.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerup", onPointerUp);
    document.removeEventListener("pointercancel", onPointerCancel);
    viewport?.removeEventListener("resize", updateTouchAction);
    element.style.touchAction = previousTouchAction;
  };
}
