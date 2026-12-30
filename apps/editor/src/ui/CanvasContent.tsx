import { memo } from "react";
import type { PageImageState } from "../canvas/page-images.js";
import type { Shape } from "@panelwalker/format";
import type { Outline } from "../canvas/outline.js";
import { paintOrder } from "../canvas/paint-order.js";
import type { Scene, ScenePage } from "../canvas/scene.js";

const shorten = (name: string, max = 36) =>
  name.length <= max
    ? name
    : `${name.slice(0, 12)}…${name.slice(name.length - (max - 13))}`;

function Placeholder({
  page,
  title,
  detail,
}: {
  page: ScenePage;
  title: string;
  detail: string;
}) {
  // Sized in view units, so it scales with the page.
  const fontSize = Math.min(0.04, page.width / 14);
  return (
    <text
      className="page-note"
      x={page.x + page.width / 2}
      y={0.5}
      textAnchor="middle"
      fontSize={fontSize}
    >
      <tspan x={page.x + page.width / 2}>{title}</tspan>
      <tspan x={page.x + page.width / 2} dy={fontSize * 1.4}>
        {detail}
      </tspan>
    </text>
  );
}

function PageBox({
  page,
  state,
}: {
  page: ScenePage;
  state: PageImageState | undefined;
}) {
  return (
    <g>
      <rect
        className="page-box"
        x={page.x}
        y={0}
        width={page.width}
        height={1}
        vectorEffect="non-scaling-stroke"
      />
      {!page.exists ? (
        <Placeholder
          page={page}
          title="Missing from the archive"
          detail={shorten(page.file)}
        />
      ) : state?.status === "ready" ? (
        <image
          href={state.url}
          x={page.x}
          y={0}
          width={page.width}
          height={1}
          preserveAspectRatio="none"
        />
      ) : state?.status === "unreadable" ? (
        <Placeholder
          page={page}
          title="Can’t read this page"
          detail={shorten(page.file)}
        />
      ) : null}
    </g>
  );
}

export function OutlineShape({
  outline,
  className,
}: {
  outline: Outline;
  className: string;
}) {
  const common = {
    className,
    vectorEffect: "non-scaling-stroke" as const,
    strokeDasharray: outline.dashed ? "6 4" : undefined,
  };
  return outline.kind === "rect" ? (
    <rect
      {...common}
      x={outline.x}
      y={outline.y}
      width={outline.width}
      height={outline.height}
    />
  ) : (
    <polygon {...common} points={outline.points} />
  );
}

/**
 * The pages and cell outlines in view coordinates. Memoised: it does not
 * depend on the camera, so panning and zooming never re-render it.
 */
export const CanvasContent = memo(function CanvasContent({
  scene,
  states,
  shapes,
  selectedCell,
  hiddenCell,
}: {
  scene: Scene;
  states: ReadonlyMap<string, PageImageState>;
  /** The view's cell shapes, by cell index. */
  shapes: readonly Shape[];
  selectedCell: number | null;
  /** A cell whose outline is drawn by the overlay while it is dragged. */
  hiddenCell: number | null;
}) {
  return (
    <>
      {scene.pages.map((page, i) => (
        <PageBox
          key={`${i}:${page.file}`}
          page={page}
          state={states.get(page.file)}
        />
      ))}
      {paintOrder(scene.outlines, selectedCell).map((outline) => {
        if (outline.cell === hiddenCell) return null;
        const type = shapes[outline.cell]?.type;
        const solid = type === "rect" || type === "polygon";
        return (
          <g
            key={outline.cell}
            data-cell={outline.cell}
            className={
              outline.cell === selectedCell
                ? "cell-outline is-selected"
                : "cell-outline"
            }
          >
            <OutlineShape outline={outline} className="cell-halo" />
            <OutlineShape outline={outline} className="cell-line" />
            {/* Rects and polygons are clickable inside; `full` and unknown
                shapes on their stroke only, so they never block other cells. */}
            <OutlineShape
              outline={outline}
              className={solid ? "cell-hit" : "cell-hit-stroke"}
            />
          </g>
        );
      })}
    </>
  );
});
