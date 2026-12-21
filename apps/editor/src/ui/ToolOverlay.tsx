import type { PolygonShape, RectShape, Shape } from "@cellwalker/format";
import { shapeOutline } from "../canvas/outline.js";
import { handleCursor, rectHandlePoints } from "../canvas/select-gesture.js";
import type { Tool } from "../state/editor-store.js";
import { OutlineShape } from "./CanvasContent.js";

/** Handle sizes in screen pixels. */
const HANDLE_PX = 8;
const HANDLE_HIT_PX = 12;

function Handle({
  x,
  y,
  zoom,
  round,
  cursor,
  ...data
}: {
  x: number;
  y: number;
  zoom: number;
  round: boolean;
  cursor: string;
  "data-handle"?: string;
  "data-vertex"?: number;
}) {
  const visible = HANDLE_PX / zoom;
  const hit = HANDLE_HIT_PX / zoom;
  return (
    <g {...data} style={{ cursor }}>
      {round ? (
        <circle
          className="tool-handle"
          cx={x}
          cy={y}
          r={visible / 2}
          vectorEffect="non-scaling-stroke"
        />
      ) : (
        <rect
          className="tool-handle"
          x={x - visible / 2}
          y={y - visible / 2}
          width={visible}
          height={visible}
          vectorEffect="non-scaling-stroke"
        />
      )}
      <rect
        className="tool-handle-hit"
        x={x - hit / 2}
        y={y - hit / 2}
        width={hit}
        height={hit}
      />
    </g>
  );
}

function Handles({ shape, zoom }: { shape: Shape; zoom: number }) {
  if (shape.type === "rect") {
    return rectHandlePoints(shape as RectShape).map(({ handle, point }) => (
      <Handle
        key={handle}
        x={point[0]}
        y={point[1]}
        zoom={zoom}
        round={false}
        cursor={handleCursor(handle)}
        data-handle={handle}
      />
    ));
  }
  if (shape.type === "polygon") {
    return (shape as PolygonShape).points.map(([x, y], i) => (
      <Handle
        key={i}
        x={x}
        y={y}
        zoom={zoom}
        round
        cursor="move"
        data-vertex={i}
      />
    ));
  }
  return null;
}

/**
 * Tool state in view coordinates, drawn inside the camera transform: the box
 * draft, and in the select tool the handles of the selected cell (and its
 * shape while it is being dragged). Only handles take pointer events.
 */
export function ToolOverlay({
  tool,
  zoom,
  viewWidth,
  draft,
  selected,
  preview,
}: {
  tool: Tool;
  zoom: number;
  viewWidth: number;
  draft: RectShape | null;
  /** The selected cell's shape, or null. */
  selected: Shape | null;
  /** The shape being dragged, or null. */
  preview: Shape | null;
}) {
  const shape = tool === "select" ? (preview ?? selected) : null;
  const outline = preview ? shapeOutline(preview, viewWidth) : null;
  return (
    <>
      {draft && (
        <rect
          className="tool-draft"
          x={draft.x}
          y={draft.y}
          width={draft.w}
          height={draft.h}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {outline && (
        <g className="cell-outline is-selected">
          <OutlineShape outline={outline} className="cell-halo" />
          <OutlineShape outline={outline} className="cell-line" />
        </g>
      )}
      {shape && <Handles shape={shape} zoom={zoom} />}
    </>
  );
}
