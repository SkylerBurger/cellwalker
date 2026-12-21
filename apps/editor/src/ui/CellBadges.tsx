import { memo } from "react";
import { badgeAnchor } from "../canvas/badges.js";
import type { SceneOutline } from "../canvas/scene.js";

/** Badge geometry in screen pixels, so it keeps its size at any zoom. */
const INSET_PX = 4;
const RADIUS_PX = 9;

/**
 * Numbers (reading order, from 1) at the top-left of each cell's outline.
 * Takes `zoom` itself so that CanvasContent stays independent of the camera.
 */
export const CellBadges = memo(function CellBadges({
  outlines,
  zoom,
  selectedCell,
  hiddenCell,
}: {
  outlines: readonly SceneOutline[];
  zoom: number;
  selectedCell: number | null;
  /** A cell being dragged, drawn by the overlay instead. */
  hiddenCell: number | null;
}) {
  return (
    <>
      {outlines.map((outline) => {
        if (outline.cell === hiddenCell) return null;
        const [x, y] = badgeAnchor(outline);
        const c = INSET_PX + RADIUS_PX;
        return (
          <g
            key={outline.cell}
            data-badge={outline.cell}
            className={
              outline.cell === selectedCell
                ? "cell-badge is-selected"
                : "cell-badge"
            }
            transform={`translate(${x} ${y}) scale(${1 / zoom})`}
          >
            <circle cx={c} cy={c} r={RADIUS_PX} />
            <text x={c} y={c} textAnchor="middle" dominantBaseline="central">
              {outline.cell + 1}
            </text>
          </g>
        );
      })}
    </>
  );
});
