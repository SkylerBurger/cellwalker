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
 */
export function classifyGesture(
  dx: number,
  dy: number,
  duration: number,
  pointerType: string,
): GestureKind | null {
  if (Math.hypot(dx, dy) <= TAP_MAX_TRAVEL && duration <= TAP_MAX_DURATION) {
    return "tap";
  }
  const horizontal = Math.abs(dx);
  if (
    pointerType !== "mouse" &&
    horizontal >= SWIPE_MIN_TRAVEL &&
    horizontal >= Math.abs(dy) * SWIPE_HORIZONTAL_RATIO
  ) {
    return dx < 0 ? "swipe-left" : "swipe-right";
  }
  return null;
}
