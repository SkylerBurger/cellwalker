import type { Point, Viewport } from "@cellwalker/geometry";
import { edgePanVelocity } from "../canvas/edge-pan.js";

/** The longest step one frame may make, ms, so a slow frame is not a jump. */
export const MAX_FRAME_MS = 50;

export interface EdgePanTarget {
  /** The pointer of a drag or drawing that may pan, screen px, or null. */
  pointer(): Point | null;
  viewport(): Viewport;
  /**
   * Moves the content by screen px and brings the dragged shape along. Returns
   * false if the pan limits left the camera where it was.
   */
  panBy(dx: number, dy: number): boolean;
  /** How long the pointer must stay at the edge before it pans, ms. */
  delay(): number;
}

export interface EdgePanLoop {
  /** Call when the pointer or the drag changed: starts panning if it should. */
  update(): void;
  stop(): void;
}

/**
 * Pans frame by frame while the pointer is at or past the edge, also when it is
 * still. It ends by itself when the pointer comes back in, the drag ends or the
 * pan limit is reached; the next `update` can start it again.
 */
export function createEdgePanLoop(target: EdgePanTarget): EdgePanLoop {
  let frame: number | null = null;
  /** When this pan began, and the last frame's time. */
  let began: number | null = null;
  let last = 0;

  const velocity = (): Point | null => {
    const pointer = target.pointer();
    if (!pointer) return null;
    const v = edgePanVelocity(pointer, target.viewport());
    return v[0] === 0 && v[1] === 0 ? null : v;
  };
  const stop = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    began = null;
  };
  const tick = (now: number) => {
    frame = null;
    const v = velocity();
    if (!v) return stop();
    if (began === null) {
      began = now;
    } else if (now - began >= target.delay()) {
      const seconds = Math.min(now - last, MAX_FRAME_MS) / 1000;
      if (seconds > 0 && !target.panBy(v[0] * seconds, v[1] * seconds)) {
        return stop();
      }
    }
    last = now;
    frame = requestAnimationFrame(tick);
  };

  return {
    update() {
      if (frame === null && velocity()) frame = requestAnimationFrame(tick);
    },
    stop,
  };
}
