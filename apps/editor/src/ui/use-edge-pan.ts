import { useEffect, useRef } from "react";
import type { Point, Viewport } from "@panelwalker/geometry";
import { createEdgePanLoop } from "./edge-pan-loop.js";

/** A tool's drag or drawing that pans the canvas at its edge. */
export interface EdgePanSource {
  /** Where its pointer is, screen px, or null while it should not pan. */
  edgePointer(): Point | null;
  /** Brings the shape back under the pointer after the camera moved. */
  follow(): void;
  /** How long the pointer must stay at the edge before it pans, ms. */
  delay: number;
}

/**
 * Pans while a source's pointer is at or past the canvas's edge, unless
 * `isBlocked`.
 */
export function useEdgePan(
  sources: readonly EdgePanSource[],
  getViewport: () => Viewport,
  panBy: (dx: number, dy: number) => boolean,
  isBlocked: () => boolean = () => false,
): void {
  const latest = useRef({ sources, getViewport, panBy, isBlocked });
  useEffect(() => {
    latest.current = { sources, getViewport, panBy, isBlocked };
  });
  useEffect(() => {
    const active = () =>
      latest.current.isBlocked()
        ? undefined
        : latest.current.sources.find((s) => s.edgePointer() !== null);
    const loop = createEdgePanLoop({
      pointer: () => active()?.edgePointer() ?? null,
      viewport: () => latest.current.getViewport(),
      panBy: (dx, dy) => {
        if (!latest.current.panBy(dx, dy)) return false;
        active()?.follow();
        return true;
      },
      delay: () => active()?.delay ?? 0,
    });
    // On the window, after the tools have seen the event.
    window.addEventListener("pointermove", loop.update);
    return () => {
      window.removeEventListener("pointermove", loop.update);
      loop.stop();
    };
  }, []);
}
