import type { PolygonShape, RectShape, Shape } from "@panelwalker/format";
import type { Point } from "@panelwalker/geometry";
import { shapeOutline } from "../canvas/outline.js";
import type { RubberBand } from "../canvas/polygon-draft.js";
import { handleCursor, rectHandlePoints } from "../canvas/select-gesture.js";
import type { RectHandle } from "../canvas/shape-edit.js";
import type { Tool } from "../state/editor-store.js";
import { OutlineShape } from "./CanvasContent.js";

export interface PolygonPreview {
  points: readonly Point[];
  /** The line from the last point to where the next one would land. */
  band: RubberBand | null;
}

/** Handle sizes in screen pixels. */
const HANDLE_PX = 8;
const SELECTED_PX = 12;
const HANDLE_HIT_PX = 12;

function Handle({
  x,
  y,
  zoom,
  round,
  cursor,
  selected = false,
  ...data
}: {
  x: number;
  y: number;
  zoom: number;
  round: boolean;
  cursor: string;
  selected?: boolean;
  "data-handle"?: string;
  "data-vertex"?: number;
}) {
  const visible = HANDLE_PX / zoom;
  const hit = HANDLE_HIT_PX / zoom;
  return (
    <g {...data} style={{ cursor }}>
      {round ? (
        <circle
          className={`tool-handle${selected ? " is-selected" : ""}`}
          cx={x}
          cy={y}
          r={(selected ? SELECTED_PX / zoom : visible) / 2}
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

function Handles({
  shape,
  zoom,
  vertex,
  converting,
}: {
  shape: Shape;
  zoom: number;
  /** The selected vertex, or null. */
  vertex: number | null;
  /** The box corner a click would turn into a vertex, or null. */
  converting: RectHandle | null;
}) {
  if (shape.type === "rect") {
    return rectHandlePoints(shape as RectShape).map(({ handle, point }) => (
      <Handle
        key={handle}
        x={point[0]}
        y={point[1]}
        zoom={zoom}
        round={handle === converting}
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
        selected={i === vertex}
        data-vertex={i}
      />
    ));
  }
  return null;
}

const DOT_PX = 3;
const FIRST_DOT_PX = 5;

/** The polygon being drawn: placed segments, vertex dots and the rubber band. */
export function PolygonDraft({
  draft,
  zoom,
}: {
  draft: PolygonPreview;
  zoom: number;
}) {
  const { points, band } = draft;
  const last = points[points.length - 1];
  const first = points[0];
  if (!last || !first) return null;
  const path = points.map(([x, y]) => `${x},${y}`).join(" ");
  return (
    <g className="tool-polygon">
      {band?.closing && band.valid && (
        <polygon
          className="tool-polygon-fill"
          points={path}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {points.length > 1 && (
        <polyline
          className="tool-polygon-line"
          points={path}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {band && (
        <line
          className={`tool-polygon-band${band.valid ? "" : " is-invalid"}`}
          x1={last[0]}
          y1={last[1]}
          x2={band.to[0]}
          y2={band.to[1]}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {points.map(([x, y], i) => (
        <circle
          key={i}
          className="tool-polygon-dot"
          cx={x}
          cy={y}
          r={(i === 0 && band?.closing ? FIRST_DOT_PX : DOT_PX) / zoom}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}

/** The box being drawn. */
export function BoxOutline({ rect: { x, y, w, h } }: { rect: RectShape }) {
  return (
    <rect
      className="tool-draft"
      x={x}
      y={y}
      width={w}
      height={h}
      vectorEffect="non-scaling-stroke"
    />
  );
}

/** The outline of a shape while it is being dragged. */
export function DraggedOutline({
  shape,
  viewWidth,
}: {
  shape: Shape;
  viewWidth: number;
}) {
  const outline = shapeOutline(shape, viewWidth);
  return (
    outline && (
      <g className="cell-outline is-selected">
        <OutlineShape outline={outline} className="cell-halo" />
        <OutlineShape outline={outline} className="cell-line" />
      </g>
    )
  );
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
  vertex,
  preview,
  adding,
  converting,
  polygon,
}: {
  tool: Tool;
  zoom: number;
  viewWidth: number;
  draft: RectShape | null;
  /** The selected cell's shape, or null. */
  selected: Shape | null;
  /** The selected vertex of that shape, or null. */
  vertex: number | null;
  /** The shape being dragged, or null. */
  preview: Shape | null;
  /** Where a click would add a vertex, or null. */
  adding: Point | null;
  /** The box corner a click would turn into a vertex, or null. */
  converting: RectHandle | null;
  /** The polygon being drawn, or null. */
  polygon: PolygonPreview | null;
}) {
  const shape = tool === "select" ? (preview ?? selected) : null;
  return (
    <>
      {draft && <BoxOutline rect={draft} />}
      {preview && <DraggedOutline shape={preview} viewWidth={viewWidth} />}
      {polygon && <PolygonDraft draft={polygon} zoom={zoom} />}
      {adding && (
        <circle
          className="tool-handle is-adding"
          cx={adding[0]}
          cy={adding[1]}
          r={HANDLE_PX / 2 / zoom}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {shape && (
        <Handles
          shape={shape}
          zoom={zoom}
          vertex={vertex}
          converting={converting}
        />
      )}
    </>
  );
}
