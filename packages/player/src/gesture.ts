/** A tap moves at most this far (CSS px) ... */
export const TAP_MAX_TRAVEL = 10;
/** ... and lasts at most this long (ms). */
export const TAP_MAX_DURATION = 500;
/** A swipe travels at least this far horizontally (CSS px) ... */
export const SWIPE_MIN_TRAVEL = 40;
/** ... and at least this many times farther horizontally than vertically. */
export const SWIPE_HORIZONTAL_RATIO = 2;

export type GestureKind = "tap" | "swipe-left" | "swipe-right";

/**
 * What a finished pointer gesture was, from where and when it started and
 * ended. A mouse never swipes: dragging with it is selecting, not paging.
 * The tap and swipe thresholds cannot both be met, so a swipe is never a tap.
 *
 * `zoom` is the page zoom. CSS px grow on screen with it, so travel is
 * multiplied by it to keep the tap limit the same finger movement. A zoomed
 * drag pans the page and is never a swipe.
 */
export function classifyGesture(
  dx: number,
  dy: number,
  duration: number,
  pointerType: string,
  zoom = 1,
): GestureKind | null {
  if (
    Math.hypot(dx, dy) * zoom <= TAP_MAX_TRAVEL &&
    duration <= TAP_MAX_DURATION
  ) {
    return "tap";
  }
  const horizontal = Math.abs(dx);
  if (
    pointerType !== "mouse" &&
    zoom <= 1 &&
    horizontal >= SWIPE_MIN_TRAVEL &&
    horizontal >= Math.abs(dy) * SWIPE_HORIZONTAL_RATIO
  ) {
    return dx < 0 ? "swipe-left" : "swipe-right";
  }
  return null;
}

/**
 * Whether a pointer has moved too far to still be a tap. `zoom` is the page
 * zoom, as for `classifyGesture`.
 */
export function exceedsTapSlop(dx: number, dy: number, zoom = 1): boolean {
  return Math.hypot(dx, dy) * zoom > TAP_MAX_TRAVEL;
}
