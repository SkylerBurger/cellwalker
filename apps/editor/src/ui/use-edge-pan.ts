import { useCallback, useEffect, useRef } from "react";
import type { Point, Viewport } from "@cellwalker/geometry";
import { createEdgePanLoop, type EdgePanLoop } from "./edge-pan-loop.js";
import { modalIsOpen } from "./modal-state.js";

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
 * Pans while a source's pointer is at or past the canvas's edge. Returns a
 * function to call whenever a pointer moved.
 */
export function useEdgePan(
  sources: readonly EdgePanSource[],
  getViewport: () => Viewport,
  panBy: (dx: number, dy: number) => boolean,
): () => void {
  const latest = useRef({ sources, getViewport, panBy });
  useEffect(() => {
    latest.current = { sources, getViewport, panBy };
  });
  const loop = useRef<EdgePanLoop | null>(null);
  useEffect(() => {
    const active = () =>
      modalIsOpen()
        ? undefined
        : latest.current.sources.find((s) => s.edgePointer() !== null);
    const created = createEdgePanLoop({
      pointer: () => active()?.edgePointer() ?? null,
      viewport: () => latest.current.getViewport(),
      panBy: (dx, dy) => {
        if (!latest.current.panBy(dx, dy)) return false;
        active()?.follow();
        return true;
      },
      delay: () => active()?.delay ?? 0,
    });
    loop.current = created;
    return () => {
      created.stop();
      loop.current = null;
    };
  }, []);
  return useCallback(() => loop.current?.update(), []);
}
