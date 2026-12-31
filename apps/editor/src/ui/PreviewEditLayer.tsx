import { useEffect, useRef, useState } from "react";
import type { Point, Viewport } from "@panelwalker/geometry";
import type { ViewTransform } from "@panelwalker/player";
import { lensAt } from "../canvas/lens.js";
import { shapeOutline } from "../canvas/outline.js";
import { rectLanding } from "../canvas/select-gesture.js";
import type { RectHandle } from "../canvas/shape-edit.js";
import type { EditResult } from "../model/index.js";
import { maxEditZoom } from "../preview/preview-camera.js";
import {
  commitPreviewDrag,
  hitPreviewHandle,
  previewHandles,
  previewOutline,
  startPreviewAlt,
  startPreviewDrag,
  updatePreviewDrag,
  type PreviewDrag,
} from "../preview/preview-edit.js";
import {
  dragIsForTarget,
  type PreviewEditTarget,
} from "../preview/preview-book.js";
import type { PolygonShape, RectShape, Walkthrough } from "@panelwalker/format";
import { CanvasContent, OutlineShape } from "./CanvasContent.js";
import { usePreferences } from "../state/app-preferences.js";
import { listenForShift } from "./shift-key.js";
import { onlyAlt } from "./use-alt-hover.js";
import { useEdgePan } from "./use-edge-pan.js";
import type { LensScene } from "./use-lens-scene.js";
import { VertexLens } from "./VertexLens.js";

const HANDLE_PX = 8;
/** Pointer hit radius in screen px (ToolOverlay's 12 px box, a little larger). */
const HIT_RADIUS_PX = 10;

/** What the overlay gives the layer to cancel a drag from outside (Esc). */
export interface PreviewEditControl {
  /** True while a handle is being dragged. */
  dragging: boolean;
  /** Cancels the drag without committing. */
  cancel(): void;
}

const pointsAttr = (points: readonly Point[]) =>
  points.map(([x, y]) => `${x},${y}`).join(" ");

const NO_SHAPES: readonly [] = [];

/** Where the dragged vertex, box corner or box edge lands, in view units. */
function dragLanding(
  { handle, shape, screen }: PreviewDrag,
  transform: ViewTransform,
): Point | undefined {
  return handle.kind === "vertex"
    ? (shape as PolygonShape).points[handle.index]
    : rectLanding(
        shape as RectShape,
        handle.handle,
        transform.screenToView(screen),
      );
}

/** The magnifier for a dragged handle or a vertex Alt just made, or nothing. */
function DragLens({
  drag,
  target,
  transform,
  viewport,
  content: { scene, states },
}: {
  drag: PreviewDrag;
  target: PreviewEditTarget;
  transform: ViewTransform;
  viewport: Viewport;
  content: LensScene;
}) {
  const zoomRatio = usePreferences((s) => s.magnifier.zoom);
  // A plain press on a handle changes nothing, until it moves.
  if (!drag.active && drag.shape === drag.original) return null;
  const landing = dragLanding(drag, transform);
  const lens =
    landing &&
    lensAt({
      pointer: drag.screen,
      landing,
      viewport,
      zoom: transform.zoom,
      maxZoom: maxEditZoom(transform.zoom, viewport, target),
      zoomRatio,
    });
  if (!lens) return null;
  const outline = shapeOutline(drag.shape, target.viewWidth);
  return (
    <VertexLens lens={lens}>
      <CanvasContent
        scene={scene}
        states={states}
        shapes={NO_SHAPES}
        selectedCell={null}
        hiddenCell={null}
      />
      {outline && (
        <g className="cell-outline">
          <OutlineShape outline={outline} className="cell-halo" />
          <OutlineShape outline={outline} className="cell-line" />
        </g>
      )}
    </VertexLens>
  );
}

/**
 * Edit handles over the preview canvas, in the canvas's CSS-px space. The SVG
 * itself ignores the pointer; presses are taken from `surfaceRef`, which holds
 * it. A press on a vertex selects it, and one off the handles clears the
 * selection. With Alt held, a press on a polygon's outline adds a vertex
 * (`adding` shows where), and one on a box corner (`converting`) turns the box
 * into a polygon. A drag commits once on pointer-up through `onCommit`, with
 * the vertex to select. Holding Shift moves a vertex in one direction only. At the
 * layer's edge a drag pans through `onPan`, and `onPanEnd` follows the last pan.
 * A magnifier beside the pointer shows where a dragged handle lands.
 */
export function PreviewEditLayer({
  target,
  doc,
  transform,
  controlRef,
  surfaceRef,
  selectedVertex,
  adding,
  converting,
  lensScene,
  onSelectVertex,
  onCommit,
  onPan,
  onPanEnd,
}: {
  target: PreviewEditTarget;
  doc: Walkthrough;
  transform: ViewTransform;
  controlRef: { current: PreviewEditControl };
  surfaceRef: { readonly current: HTMLElement | null };
  selectedVertex: number | null;
  /** Where a press would add a vertex now, screen px, or null. */
  adding: Point | null;
  /** The box corner a press would turn into a vertex now, or null. */
  converting: RectHandle | null;
  /** What the magnifier shows, or null for no magnifier. */
  lensScene: LensScene | null;
  onSelectVertex(index: number | null): void;
  onCommit(result: EditResult, vertex: number | null): void;
  /** Pans by screen px. Returns the new transform, or null at the pan limit. */
  onPan(dx: number, dy: number): ViewTransform | null;
  onPanEnd(): void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<PreviewDrag | null>(null);
  /** The pointer that drags; others are ignored meanwhile. */
  const pointerRef = useRef<number | null>(null);
  // The cell the drag began on; a drag is only committed to that cell.
  const dragTargetRef = useRef({
    viewIndex: target.viewIndex,
    cellIndex: target.cellIndex,
  });
  const [drag, setDrag] = useState<PreviewDrag | null>(null);
  /** The layer's size, for the magnifier: measured when a drag begins. */
  const [viewport, setViewport] = useState<Viewport>({ width: 0, height: 0 });

  // Leaving (toggled off, cell changed) abandons any drag.
  useEffect(
    () => () => {
      dragRef.current = null;
      controlRef.current = { dragging: false, cancel: () => {} };
    },
    [controlRef],
  );

  const latest = useRef({ transform, viewWidth: target.viewWidth });
  useEffect(() => {
    latest.current = { transform, viewWidth: target.viewWidth };
  });

  const update = (screen: Point, shift: boolean) => {
    const d = dragRef.current;
    if (!d) return;
    const { transform, viewWidth } = latest.current;
    const next = updatePreviewDrag(d, screen, transform, viewWidth, shift);
    dragRef.current = next;
    setDrag(next);
  };

  // Shift locks and frees a dragged vertex without the pointer moving.
  useEffect(
    () =>
      listenForShift((down) => {
        if (dragRef.current) update(dragRef.current.screen, down);
      }),
    [],
  );

  const layerSize = (): Viewport => {
    const rect = svgRef.current?.getBoundingClientRect();
    return { width: rect?.width ?? 0, height: rect?.height ?? 0 };
  };

  /** The drag has panned. */
  const pannedRef = useRef(false);
  useEdgePan(
    [
      {
        edgePointer: () => {
          const d = dragRef.current;
          return d?.active ? d.screen : null;
        },
        follow: () => {
          const d = dragRef.current;
          // A lock lasts as long as Shift is held.
          if (d) update(d.screen, d.lock !== null);
        },
        delay: 0,
      },
    ],
    layerSize,
    (dx, dy) => {
      const next = onPan(dx, dy);
      if (!next) return false;
      // The drag follows before this renders again.
      latest.current.transform = next;
      pannedRef.current = true;
      return true;
    },
  );

  const finish = () => {
    if (pannedRef.current) onPanEnd();
    pannedRef.current = false;
    dragRef.current = null;
    controlRef.current = { dragging: false, cancel: () => {} };
    setDrag(null);
  };
  const begin = (d: PreviewDrag) => {
    dragRef.current = d;
    dragTargetRef.current = {
      viewIndex: target.viewIndex,
      cellIndex: target.cellIndex,
    };
    controlRef.current = { dragging: true, cancel: finish };
    setViewport(layerSize());
    setDrag(d);
  };

  const local = (e: { clientX: number; clientY: number }): Point => {
    const rect = svgRef.current?.getBoundingClientRect();
    return [e.clientX - (rect?.left ?? 0), e.clientY - (rect?.top ?? 0)];
  };

  const press = (e: PointerEvent) => {
    const svg = svgRef.current;
    if (!svg || e.button !== 0 || dragRef.current) return;
    const at = local(e);
    const alted = onlyAlt(e)
      ? startPreviewAlt(target.shape, at, transform)
      : null;
    // Hit-test against the unedited handles, as the pointer sees them.
    const hit = hitPreviewHandle(
      previewHandles(target.shape, transform),
      at,
      HIT_RADIUS_PX,
    );
    const next = alted ?? (hit && startPreviewDrag(target.shape, hit, at));
    // After an Alt press, the vertex is selected once it is committed.
    if (!alted) onSelectVertex(hit?.kind === "vertex" ? hit.index : null);
    if (!next) return;
    e.preventDefault();
    // The layer takes the pointer, as a handle may come or go during the drag.
    svg.setPointerCapture(e.pointerId);
    pointerRef.current = e.pointerId;
    begin(next);
  };
  const latestPress = useRef(press);
  useEffect(() => {
    latestPress.current = press;
  });
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const onPointerDown = (e: PointerEvent) => latestPress.current(e);
    surface.addEventListener("pointerdown", onPointerDown);
    return () => surface.removeEventListener("pointerdown", onPointerDown);
  }, [surfaceRef]);

  const release = () => {
    const d = dragRef.current;
    if (!d) return;
    finish();
    // Discard a drag whose cell is no longer the current one.
    if (!dragIsForTarget(dragTargetRef.current, target)) return;
    const result = commitPreviewDrag(
      doc,
      target.viewIndex,
      target.cellIndex,
      d,
    );
    if (result) {
      onCommit(result, d.handle.kind === "vertex" ? d.handle.index : null);
    }
  };
  const isDragPointer = (e: React.PointerEvent) =>
    dragRef.current !== null && e.pointerId === pointerRef.current;

  const shape = drag?.shape ?? target.shape;
  const handles = previewHandles(shape, transform);
  const outline = previewOutline(shape, transform);
  const selected =
    drag?.handle.kind === "vertex" ? drag.handle.index : selectedVertex;

  return (
    <>
      <svg
        ref={svgRef}
        className="preview-edit-layer"
        data-testid="preview-edit-layer"
        onPointerMove={(e) => {
          if (isDragPointer(e)) update(local(e), e.shiftKey);
        }}
        onPointerUp={(e) => {
          if (isDragPointer(e)) release();
        }}
        onPointerCancel={(e) => {
          if (isDragPointer(e)) finish();
        }}
        onLostPointerCapture={(e) => {
          if (isDragPointer(e)) finish();
        }}
      >
        {outline && (
          <>
            <polygon
              className="preview-edit-halo"
              points={pointsAttr(outline)}
            />
            <polygon
              className="preview-edit-line"
              points={pointsAttr(outline)}
            />
          </>
        )}
        {adding && !drag && (
          <circle
            className="preview-edit-handle is-adding"
            cx={adding[0]}
            cy={adding[1]}
            r={HANDLE_PX / 2}
          />
        )}
        {handles.map((h) => {
          const round =
            h.kind === "vertex" || (!drag && h.handle === converting);
          const key = h.kind === "vertex" ? `v${h.index}` : h.handle;
          const [x, y] = h.screen;
          return (
            <g key={key}>
              {round ? (
                <circle
                  className={`preview-edit-handle${
                    h.kind === "vertex" && h.index === selected
                      ? " is-selected"
                      : ""
                  }`}
                  cx={x}
                  cy={y}
                  r={HANDLE_PX / 2}
                />
              ) : (
                <rect
                  className="preview-edit-handle"
                  x={x - HANDLE_PX / 2}
                  y={y - HANDLE_PX / 2}
                  width={HANDLE_PX}
                  height={HANDLE_PX}
                />
              )}
              <circle
                className="preview-edit-hit"
                cx={x}
                cy={y}
                r={HIT_RADIUS_PX}
                data-handle={h.kind === "vertex" ? undefined : h.handle}
                data-vertex={h.kind === "vertex" ? h.index : undefined}
              />
            </g>
          );
        })}
      </svg>
      {drag && lensScene && (
        <DragLens
          drag={drag}
          target={target}
          transform={transform}
          viewport={viewport}
          content={lensScene}
        />
      )}
    </>
  );
}
