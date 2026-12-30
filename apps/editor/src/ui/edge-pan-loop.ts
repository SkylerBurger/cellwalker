import type { Point, Viewport } from "@panelwalker/geometry";
import { edgePanVelocity, edgeTouchPx } from "../canvas/edge-pan.js";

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
  /** How long each axis has panned the way it does now, ms. */
  let held: Point = [0, 0];
  /** Which way each axis panned in the last frame. */
  let ways: Point = [0, 0];

  const velocity = (held?: Point): Point | null => {
    const pointer = target.pointer();
    if (!pointer) return null;
    const v = edgePanVelocity(
      pointer,
      target.viewport(),
      held,
      edgeTouchPx(globalThis.devicePixelRatio || 1),
    );
    return v[0] === 0 && v[1] === 0 ? null : v;
  };
  const stop = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    began = null;
    held = [0, 0];
    ways = [0, 0];
  };
  const tick = (now: number) => {
    frame = null;
    const v = velocity();
    if (!v) return stop();
    if (began === null) {
      began = now;
    } else if (now - began >= target.delay()) {
      const ms = Math.min(now - last, MAX_FRAME_MS);
      const next: Point = [Math.sign(v[0]), Math.sign(v[1])];
      const start: Point = [
        next[0] === ways[0] ? held[0] : 0,
        next[1] === ways[1] ? held[1] : 0,
      ];
      // The speed halfway through the frame, so that the frame rate does not
      // change the distance while it rises.
      const speed = velocity([start[0] + ms / 2, start[1] + ms / 2]) ?? v;
      held = [start[0] + ms, start[1] + ms];
      ways = next;
      const seconds = ms / 1000;
      if (
        seconds > 0 &&
        !target.panBy(speed[0] * seconds, speed[1] * seconds)
      ) {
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
