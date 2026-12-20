/** Easing function: maps progress 0..1 to eased progress, 0 to 0 and 1 to 1. */
export type Easing = (t: number) => number;

/** Ease-in-out cubic: slow start, fast middle, slow end. */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}
