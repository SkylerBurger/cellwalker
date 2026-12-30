import type { ReactNode } from "react";
import { LENS_PX, type Lens } from "../canvas/lens.js";

const CENTER = LENS_PX / 2;
/** The ring around the landing point, screen px. */
const RING_PX = 6;

/**
 * A round magnifier over the canvas: `children`, in view coordinates, through
 * the lens's own camera, with a ring around its center. It never takes the
 * pointer. Place it beside the canvas's surface, not inside, so that what it
 * draws is not taken for the cells and handles there.
 */
export function VertexLens({
  lens: { left, top, camera },
  children,
}: {
  lens: Lens;
  children: ReactNode;
}) {
  const [x, y] = camera.center;
  return (
    <div
      className="vertex-lens"
      data-testid="vertex-lens"
      aria-hidden="true"
      style={{ left, top, width: LENS_PX, height: LENS_PX }}
    >
      <svg width={LENS_PX} height={LENS_PX}>
        <g
          transform={`translate(${CENTER - x * camera.zoom} ${
            CENTER - y * camera.zoom
          }) scale(${camera.zoom})`}
        >
          {children}
        </g>
        <circle
          className="vertex-lens-ring-halo"
          cx={CENTER}
          cy={CENTER}
          r={RING_PX}
        />
        <circle
          className="vertex-lens-ring"
          cx={CENTER}
          cy={CENTER}
          r={RING_PX}
        />
      </svg>
    </div>
  );
}
