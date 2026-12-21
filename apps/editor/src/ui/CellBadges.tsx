import { memo, useMemo } from "react";
import {
  BADGE_INSET_PX as INSET_PX,
  BADGE_RADIUS_PX as RADIUS_PX,
  BADGE_SIZE_PX,
  badgeAnchor,
  layoutBadges,
} from "../canvas/badges.js";
import type { SceneOutline } from "../canvas/scene.js";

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
  // Includes the hidden cell so other badges don't jump during a drag.
  const positions = useMemo(
    () =>
      layoutBadges(
        outlines.map((outline) => ({
          cell: outline.cell,
          anchor: badgeAnchor(outline),
          width: BADGE_SIZE_PX,
          height: BADGE_SIZE_PX,
        })),
        zoom,
      ),
    [outlines, zoom],
  );
  return (
    <>
      {outlines.map((outline) => {
        if (outline.cell === hiddenCell) return null;
        const [x, y] = positions.get(outline.cell) ?? badgeAnchor(outline);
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
