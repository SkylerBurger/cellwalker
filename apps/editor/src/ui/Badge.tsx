import type { BadgeStyle } from "../canvas/badge-style.js";
import { BADGE_INSET_PX } from "../canvas/badges.js";

/** One badge, with its disc inset from the group's origin. */
export function Badge({
  style,
  number,
}: {
  style: BadgeStyle;
  number: number;
}) {
  const { radius, edge } = style;
  const c = BADGE_INSET_PX + radius;
  return (
    <>
      <circle
        cx={c}
        cy={c}
        r={radius}
        style={{
          fill: style.fill,
          stroke: style.ringColor,
          strokeWidth: style.ringWidth,
        }}
      />
      {edge && (
        <circle
          cx={c}
          cy={c}
          r={radius + (style.ringWidth + edge.width) / 2}
          style={{
            fill: "none",
            stroke: edge.color,
            strokeWidth: edge.width,
          }}
        />
      )}
      <text
        x={c}
        y={c}
        textAnchor="middle"
        dominantBaseline="central"
        style={{ fill: style.textColor, fontSize: style.textSize }}
      >
        {number}
      </text>
    </>
  );
}
