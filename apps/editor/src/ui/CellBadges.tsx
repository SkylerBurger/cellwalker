import { memo, useMemo } from "react";
import { badgeFootprint, badgeStyle } from "../canvas/badge-style.js";
import { badgeAnchor, layoutBadges } from "../canvas/badges.js";
import type { SceneOutline } from "../canvas/scene.js";
import { usePreferences } from "../state/app-preferences.js";
import { Badge } from "./Badge.js";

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
  const preferences = usePreferences((s) => s.badges);
  const footprint = badgeFootprint(preferences);
  // Includes the hidden cell so other badges don't jump during a drag.
  const positions = useMemo(
    () =>
      layoutBadges(
        outlines.map((outline) => ({
          cell: outline.cell,
          anchor: badgeAnchor(outline),
          width: footprint,
          height: footprint,
        })),
        zoom,
      ),
    [outlines, zoom, footprint],
  );
  if (!preferences.visible) return null;
  const normal = badgeStyle(preferences, false);
  const selected = badgeStyle(preferences, true);
  return (
    <>
      {outlines.map((outline) => {
        if (outline.cell === hiddenCell) return null;
        const [x, y] = positions.get(outline.cell) ?? badgeAnchor(outline);
        const isSelected = outline.cell === selectedCell;
        return (
          <g
            key={outline.cell}
            data-badge={outline.cell}
            className={isSelected ? "cell-badge is-selected" : "cell-badge"}
            transform={`translate(${x} ${y}) scale(${1 / zoom})`}
          >
            <Badge
              style={isSelected ? selected : normal}
              number={outline.cell + 1}
            />
          </g>
        );
      })}
    </>
  );
});
