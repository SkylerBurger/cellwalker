import { badgeStyle } from "../canvas/badge-style.js";
import type { BadgePreferences } from "../state/preferences.js";
import { Badge } from "./Badge.js";

/**
 * Two cells of a pretend page, the second one selected, with their badges as
 * large as on the canvas. There is no viewBox, so a unit is a screen pixel.
 */
export function BadgeSample({
  preferences,
}: {
  preferences: BadgePreferences;
}) {
  return (
    <svg
      className="badge-sample"
      role="img"
      aria-label="Sample: two cells, the second one selected"
    >
      {[false, true].map((selected, i) => (
        <svg key={i} x={`${i * 50}%`} width="50%" height="100%">
          <svg x="8" y="8" overflow="visible">
            <g
              className={selected ? "cell-outline is-selected" : "cell-outline"}
            >
              <rect className="cell-halo" />
              <rect className="cell-line" />
            </g>
            {preferences.visible && (
              <g className="cell-badge">
                <Badge
                  style={badgeStyle(preferences, selected)}
                  number={i + 1}
                />
              </g>
            )}
          </svg>
        </svg>
      ))}
    </svg>
  );
}
