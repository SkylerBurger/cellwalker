import type { RectShape } from "@cellwalker/format";

/**
 * In-progress tool shapes in view coordinates. Drawn inside the camera
 * transform; never catches pointer events.
 */
export function ToolOverlay({ draft }: { draft: RectShape | null }) {
  if (!draft) return null;
  return (
    <rect
      className="tool-draft"
      x={draft.x}
      y={draft.y}
      width={draft.w}
      height={draft.h}
      vectorEffect="non-scaling-stroke"
    />
  );
}
