// Pointer and wheel input for Preview while a shape is being edited. It stands
// in for the player's `attachInput`, so nothing here steps, taps or switches
// modes; it only moves the camera, with the main canvas's controls.

import type { Point, Viewport } from "@panelwalker/geometry";
import { exceedsTapSlop, isZoomed } from "@panelwalker/player";
import { normalizeWheel, wheelZoomFactor } from "../canvas/camera.js";

/** The wheel has been still this long (ms): the camera is settled. */
export const WHEEL_SETTLE_MS = 150;
/** The handles' hit areas, which take their own drags. */
export const HANDLE_SELECTOR = ".preview-edit-hit";

export interface EditInputTarget {
  /** The size of the page area, in CSS px. */
  viewport(): Viewport;
  /** Moves the content by CSS px. */
  panBy(dx: number, dy: number): void;
  /** Zooms by `factor` about a point, in CSS px from the surface's top-left. */
  zoomAt(point: Point, factor: number): void;
  /** Called once when a pan or zoom ends. */
  settle(): void;
  /** Whether Space is held, so a plain drag pans. */
  spaceHeld(): boolean;
  /** Whether a handle is being dragged. The camera stays still then. */
  handleDragging(): boolean;
  /** Told when a drag starts and stops panning, for the cursor. */
  onPanning(panning: boolean): void;
  /** One finger tapped the page, off the handles. */
  onTap(): void;
}

/**
 * Connects panning and zooming on `surface` to `target`: the wheel pans, Ctrl+
 * wheel or a trackpad pinch zooms, and Space+drag or middle-drag pans, on a
 * handle too. On touch one finger pans, unless it starts on a handle, and two
 * pinch; a tap is reported, as nothing else sees it. While the browser itself is
 * pinch-zoomed, touches and the wheel are left to it, as when reading, so the
 * author can always get back out. Returns a function that undoes it.
 *
 * Pointer-downs are caught on the way in and stopped if they pan, so that the
 * handles, below `surface`, never see them.
 */
export function attachEditInput(
  surface: HTMLElement,
  target: EditInputTarget,
): () => void {
  const document = surface.ownerDocument;
  // Missing in some environments; then the browser counts as unzoomed.
  const browser = document.defaultView?.visualViewport ?? null;
  const previousTouchAction = surface.style.touchAction;
  const updateTouchAction = () => {
    surface.style.touchAction = isZoomed(browser)
      ? "pan-x pan-y pinch-zoom"
      : "none";
  };
  updateTouchAction();
  /** The pointers panning or pinching, with their last client positions. */
  const pointers = new Map<number, Point>();
  /** Where a finger landed, while it may still be a tap. */
  let tapStart: Point | null = null;
  let wheelTimer: ReturnType<typeof setTimeout> | undefined;

  const local = ([x, y]: Point): Point => {
    const rect = surface.getBoundingClientRect();
    return [x - rect.left, y - rect.top];
  };
  /** Midpoint of the pointers, and the distance between two (else 0). */
  const spread = (): { center: Point; distance: number } => {
    const [a, b = a] = [...pointers.values()] as [Point, Point?];
    return {
      center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      distance: Math.hypot(a[0] - b[0], a[1] - b[1]),
    };
  };
  const end = () => {
    if (pointers.size === 0) return;
    pointers.clear();
    target.onPanning(false);
    target.settle();
  };

  const onPointerDown = (event: PointerEvent) => {
    if (target.handleDragging()) return;
    const touch = event.pointerType === "touch";
    if (touch && isZoomed(browser)) return;
    // A new first pointer means an earlier one was lost.
    if (event.isPrimary && touch) end();
    if (pointers.size === 0) {
      const onHandle =
        (event.target as Element | null)?.closest(HANDLE_SELECTOR) != null;
      const pans = touch
        ? !onHandle
        : event.button === 1 || (event.button === 0 && target.spaceHeld());
      if (!pans) return;
    }
    event.preventDefault();
    event.stopPropagation();
    // A second finger makes a pinch; anything more is ignored.
    if (pointers.size > 0 && !(touch && pointers.size === 1)) return;
    tapStart =
      touch && pointers.size === 0 ? [event.clientX, event.clientY] : null;
    if (pointers.size === 0) target.onPanning(true);
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
    surface.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!pointers.has(event.pointerId)) return;
    const before = spread();
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
    const after = spread();
    if (
      tapStart &&
      exceedsTapSlop(event.clientX - tapStart[0], event.clientY - tapStart[1])
    ) {
      tapStart = null;
    }
    // Zoom about the old midpoint, then follow it: the content under the
    // fingers stays under them.
    if (before.distance > 0 && after.distance > 0) {
      target.zoomAt(local(before.center), after.distance / before.distance);
    }
    target.panBy(
      after.center[0] - before.center[0],
      after.center[1] - before.center[1],
    );
  };

  const onPointerEnd = (event: PointerEvent) => {
    if (!pointers.has(event.pointerId)) return;
    // With one finger left, it carries on as a pan.
    if (pointers.size > 1) {
      pointers.delete(event.pointerId);
      return;
    }
    const tapped = tapStart !== null && event.type === "pointerup";
    tapStart = null;
    end();
    if (tapped) target.onTap();
  };

  const onWheel = (event: WheelEvent) => {
    if (isZoomed(browser)) return;
    event.preventDefault();
    if (target.handleDragging()) return;
    let { dx, dy } = normalizeWheel(event, target.viewport());
    if (event.ctrlKey || event.metaKey) {
      target.zoomAt(local([event.clientX, event.clientY]), wheelZoomFactor(dy));
    } else {
      // Shift turns vertical scrolling sideways where the browser has not.
      if (event.shiftKey && dx === 0) [dx, dy] = [dy, 0];
      // Scrolling down moves the content up.
      target.panBy(-dx, -dy);
    }
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => target.settle(), WHEEL_SETTLE_MS);
  };

  // No middle-click autoscroll or paste.
  const onMiddle = (event: MouseEvent) => {
    if (event.button === 1) event.preventDefault();
  };

  browser?.addEventListener("resize", updateTouchAction);
  surface.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("pointermove", onPointerMove);
  document.addEventListener("pointerup", onPointerEnd);
  document.addEventListener("pointercancel", onPointerEnd);
  surface.addEventListener("wheel", onWheel, { passive: false });
  surface.addEventListener("mousedown", onMiddle);
  surface.addEventListener("auxclick", onMiddle);
  return () => {
    clearTimeout(wheelTimer);
    end();
    browser?.removeEventListener("resize", updateTouchAction);
    surface.style.touchAction = previousTouchAction;
    surface.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerup", onPointerEnd);
    document.removeEventListener("pointercancel", onPointerEnd);
    surface.removeEventListener("wheel", onWheel);
    surface.removeEventListener("mousedown", onMiddle);
    surface.removeEventListener("auxclick", onMiddle);
  };
}
