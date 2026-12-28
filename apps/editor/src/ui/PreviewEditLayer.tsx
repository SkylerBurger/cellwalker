import { useEffect, useRef, useState } from "react";
import type { Point } from "@cellwalker/geometry";
import type { ViewTransform } from "@cellwalker/player";
import type { EditResult } from "../model/index.js";
import {
  commitPreviewDrag,
  hitPreviewHandle,
  previewHandles,
  previewOutline,
  startPreviewDrag,
  updatePreviewDrag,
  type PreviewDrag,
} from "../preview/preview-edit.js";
import {
  dragIsForTarget,
  type PreviewEditTarget,
} from "../preview/preview-book.js";
import type { Walkthrough } from "@cellwalker/format";
import { listenForShift } from "./shift-key.js";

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

/**
 * Edit handles over the preview canvas, in the canvas's CSS-px space. The SVG
 * itself ignores the pointer; only a pointer-down within the hit radius of a
 * handle is taken, so everything else reaches the Reader. A drag commits once
 * on pointer-up through `onCommit`. Holding Shift moves a vertex in one
 * direction only.
 */
export function PreviewEditLayer({
  target,
  doc,
  transform,
  controlRef,
  onCommit,
}: {
  target: PreviewEditTarget;
  doc: Walkthrough;
  transform: ViewTransform;
  controlRef: { current: PreviewEditControl };
  onCommit(result: EditResult): void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<PreviewDrag | null>(null);
  // The cell the drag began on; a drag is only committed to that cell.
  const dragTargetRef = useRef({
    viewIndex: target.viewIndex,
    cellIndex: target.cellIndex,
  });
  const [drag, setDrag] = useState<PreviewDrag | null>(null);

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

  const finish = () => {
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
    setDrag(d);
  };

  const local = (e: React.PointerEvent): Point => {
    const rect = svgRef.current?.getBoundingClientRect();
    return [e.clientX - (rect?.left ?? 0), e.clientY - (rect?.top ?? 0)];
  };

  const shape = drag?.shape ?? target.shape;
  const handles = previewHandles(shape, transform);
  const outline = previewOutline(shape, transform);

  return (
    <svg
      ref={svgRef}
      className="preview-edit-layer"
      data-testid="preview-edit-layer"
    >
      {outline && (
        <>
          <polygon className="preview-edit-halo" points={pointsAttr(outline)} />
          <polygon className="preview-edit-line" points={pointsAttr(outline)} />
        </>
      )}
      {handles.map((h) => {
        const round = h.kind === "vertex";
        const key = h.kind === "vertex" ? `v${h.index}` : h.handle;
        const [x, y] = h.screen;
        return (
          <g key={key}>
            {round ? (
              <circle
                className="preview-edit-handle"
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
              onPointerDown={(e) => {
                if (e.button !== 0 || dragRef.current) return;
                // Hit-test against the unedited handles, as the pointer sees them.
                const hit = hitPreviewHandle(
                  previewHandles(target.shape, transform),
                  local(e),
                  HIT_RADIUS_PX,
                );
                if (!hit) return;
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                begin(startPreviewDrag(target.shape, hit, local(e)));
              }}
              onPointerMove={(e) => update(local(e), e.shiftKey)}
              onPointerUp={(e) => {
                const d = dragRef.current;
                if (!d) return;
                e.stopPropagation();
                finish();
                // Discard a drag whose cell is no longer the current one.
                if (!dragIsForTarget(dragTargetRef.current, target)) return;
                const result = commitPreviewDrag(
                  doc,
                  target.viewIndex,
                  target.cellIndex,
                  d,
                );
                if (result) onCommit(result);
              }}
              onPointerCancel={finish}
              onLostPointerCapture={() => {
                if (dragRef.current) finish();
              }}
            />
          </g>
        );
      })}
    </svg>
  );
}
