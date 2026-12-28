import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type { Walkthrough } from "@cellwalker/format";
import type { Camera, Point, Viewport } from "@cellwalker/geometry";
import type { LoadedBook } from "../book/load-book.js";
import {
  normalizeWheel,
  screenToView,
  panCamera,
  wheelZoomFactor,
  zoomAtScreenPoint,
  zoomLimits,
  zoomPercent,
  type Rect,
  type ZoomLimits,
} from "../canvas/camera.js";
import {
  fitCamera,
  resizedCamera,
  shouldRefit,
  type FitKey,
} from "../canvas/fit.js";
import { buildScene, imageWindow } from "../canvas/scene.js";
import { addSpot } from "../canvas/select-gesture.js";
import { polygonBackspaceAction } from "../canvas/tools.js";
import { usePreferences } from "../state/app-preferences.js";
import { useEditor } from "../state/app-store.js";
import {
  pageOrderOf,
  pageSizesOf,
  selectedVertexIndex,
} from "../state/editor-store.js";
import { modalIsOpen } from "./modal-state.js";
import { CanvasContent } from "./CanvasContent.js";
import { CellBadges } from "./CellBadges.js";
import { ToolOverlay } from "./ToolOverlay.js";
import { ToolRail } from "./ToolRail.js";
import { CANVAS_ID } from "./canvas-focus.js";
import { useCanvasTools } from "./use-canvas-tools.js";
import { usePageImages } from "./use-page-images.js";
import { usePageReader } from "./use-page-reader.js";

/** Screen pixels moved by one arrow key press. */
const KEY_PAN_PX = 64;
/** Zoom factor of the tool rail buttons and the + and - keys. */
const STEP_ZOOM = 1.25;

const INITIAL_CAMERA: Camera = { center: [0.5, 0.5], zoom: 1 };
const NO_VIEWPORT: Viewport = { width: 0, height: 0 };

export function WorkspaceCanvas() {
  const book = useEditor((s) => s.book);
  const walkthrough = useEditor((s) => s.walkthrough);
  const viewIndex = useEditor((s) => s.selectedView);
  const pagesOpen = usePreferences((s) => s.panels.pages);
  if (!book || !walkthrough) return null;
  if (walkthrough.views.length === 0) {
    return (
      <div className="canvas canvas-empty">
        <p>
          This walkthrough has no views yet.{" "}
          {pagesOpen
            ? "Add a page from the strip to start."
            : "Open the pages panel and add a page to start."}
        </p>
      </div>
    );
  }
  return (
    <CanvasStage book={book} walkthrough={walkthrough} viewIndex={viewIndex} />
  );
}

/**
 * Whether a space key press belongs to the canvas: it (or nothing) has focus,
 * or the mouse is over it and focus was only left behind by a click, e.g. on a
 * thumbnail or blank space in the side panel. Text fields and controls reached
 * by keyboard keep their space.
 */
function spaceBelongsToCanvas(
  target: EventTarget | null,
  surface: Element,
  focusedByKeyboard: boolean,
) {
  if (
    target === surface ||
    target === document.body ||
    target === document.documentElement
  ) {
    return true;
  }
  return (
    target instanceof HTMLElement &&
    target.matches("button, [role=tabpanel]") &&
    !focusedByKeyboard &&
    surface.matches(":hover")
  );
}

function CanvasStage({
  book,
  walkthrough,
  viewIndex,
}: {
  book: LoadedBook;
  walkthrough: Walkthrough;
  viewIndex: number;
}) {
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const selectedCell = useEditor((s) => s.selectedCell);
  const selectedVertex = useEditor(selectedVertexIndex);
  const pageOrder = useEditor((s) => s.pageOrder);
  const blankPages = useEditor((s) => s.blankPages);
  const deletedPages = useEditor((s) => s.deletedPages);
  const archivePaths = useMemo(
    () => new Set(pageOrderOf({ book, pageOrder })),
    [book, pageOrder],
  );
  const sizes = useMemo(
    () => pageSizesOf({ book, blankPages, deletedPages }),
    [book, blankPages, deletedPages],
  );
  const scene = useMemo(
    () =>
      buildScene({
        walkthrough,
        viewIndex,
        archivePaths,
        sizes,
      }),
    [walkthrough, viewIndex, archivePaths, sizes],
  );

  const shapes = useMemo(
    () => (walkthrough.views[viewIndex]?.cells ?? []).map((c) => c.shape),
    [walkthrough, viewIndex],
  );

  // Page images: the selected view's pages first, then its neighbours'.
  const pageWindow = useMemo(
    () => imageWindow(walkthrough, viewIndex, archivePaths),
    [walkthrough, viewIndex, archivePaths],
  );
  const states = usePageImages(
    usePageReader(book.cbz),
    pageWindow.current,
    pageWindow.near,
  );

  // Camera state is local: panning re-renders only this component, and
  // the memoised content below stays as it is.
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [camera, setCameraState] = useState<Camera>(INITIAL_CAMERA);
  const [viewport, setViewport] = useState<Viewport>(NO_VIEWPORT);
  const cameraRef = useRef(camera);
  const fittedRef = useRef(true);
  const lastFitKey = useRef<FitKey | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [panning, setPanning] = useState(false);
  /**
   * The focus outline is hidden from the first click in the canvas until Tab
   * brings the focus back to it. `:focus-visible` can't tell: it also matches
   * when a script moves the focus, as a click here does.
   */
  const [pointerUsed, setPointerUsed] = useState(false);

  const sceneWidth = scene?.width ?? 1;
  const layoutKey = scene?.layoutKey ?? "";
  const content: Rect = useMemo(
    () => ({ x: 0, y: 0, w: sceneWidth, h: 1 }),
    [sceneWidth],
  );
  const fit = useMemo(() => fitCamera(content, viewport), [content, viewport]);
  const limits: ZoomLimits | null = useMemo(
    () => (fit ? zoomLimits(fit.zoom) : null),
    [fit],
  );

  // The latest values, for event handlers that outlive a render.
  const latest = useRef({ content, fit, limits, viewport });
  useLayoutEffect(() => {
    latest.current = { content, fit, limits, viewport };
  });

  const setCamera = useCallback((next: Camera) => {
    cameraRef.current = next;
    setCameraState(next);
  }, []);
  /** A camera change the user made: the view is no longer "fitted". */
  const moveCamera = useCallback(
    (next: Camera) => {
      fittedRef.current = false;
      setCamera(next);
    },
    [setCamera],
  );

  // Measure the area, and follow its size.
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const measure = () =>
      setViewport((old) =>
        old.width === surface.clientWidth && old.height === surface.clientHeight
          ? old
          : { width: surface.clientWidth, height: surface.clientHeight },
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(surface);
    return () => observer.disconnect();
  }, []);

  const viewObject = walkthrough.views[viewIndex];
  // Fit when the book, the selected view or its layout changes (not when only
  // its cells do); when only the size changes, stay fitted or keep the camera.
  useLayoutEffect(() => {
    if (!fit) return; // Zero-size: try again when there is room.
    const key: FitKey = { book, viewIndex, view: viewObject, layoutKey };
    if (shouldRefit(lastFitKey.current, key)) {
      lastFitKey.current = key;
      fittedRef.current = true;
      setCamera(fit);
    } else {
      setCamera(
        resizedCamera(
          cameraRef.current,
          fittedRef.current,
          fit,
          latest.current.viewport,
          latest.current.content,
        ),
      );
    }
  }, [fit, book, viewIndex, viewObject, layoutKey, setCamera]);

  const screenPoint = useCallback((clientX: number, clientY: number): Point => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    return [clientX - (rect?.left ?? 0), clientY - (rect?.top ?? 0)];
  }, []);

  const zoomBy = useCallback(
    (factor: number, at?: Point) => {
      const { content, limits, viewport } = latest.current;
      if (!limits) return;
      moveCamera(
        zoomAtScreenPoint(
          cameraRef.current,
          viewport,
          content,
          limits,
          factor,
          at ?? [viewport.width / 2, viewport.height / 2],
        ),
      );
    },
    [moveCamera],
  );
  const panBy = useCallback(
    (dx: number, dy: number) => {
      const { content, limits, viewport } = latest.current;
      if (!limits) return;
      moveCamera(
        panCamera(cameraRef.current, viewport, content, limits, dx, dy),
      );
    },
    [moveCamera],
  );
  const fitView = useCallback(() => {
    const { fit } = latest.current;
    if (!fit) return;
    fittedRef.current = true;
    setCamera(fit);
  }, [setCamera]);

  // Wheel: a native, non-passive listener, so the page never scrolls or zooms.
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { viewport } = latest.current;
      let { dx, dy } = normalizeWheel(event, viewport);
      if (event.ctrlKey || event.metaKey) {
        zoomBy(wheelZoomFactor(dy), screenPoint(event.clientX, event.clientY));
        return;
      }
      // Shift turns vertical scrolling sideways where the browser has not.
      if (event.shiftKey && dx === 0) [dx, dy] = [dy, 0];
      // Scrolling down moves the content up.
      panBy(-dx, -dy);
    };
    surface.addEventListener("wheel", onWheel, { passive: false });
    return () => surface.removeEventListener("wheel", onWheel);
  }, [zoomBy, panBy, screenPoint]);

  useEffect(() => {
    let tabbing = false;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      tabbing =
        event.key === "Tab" &&
        !(event.altKey || event.ctrlKey || event.metaKey);
    };
    const onPointerDown = () => (tabbing = false);
    const onFocusIn = (event: FocusEvent) => {
      if (tabbing && event.target === surfaceRef.current) setPointerUsed(false);
    };
    // Capturing, so that nothing can stop them on the way.
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("focusin", onFocusIn, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("focusin", onFocusIn, true);
    };
  }, []);

  // Space turns a drag into a pan. Typing and buttons elsewhere keep space.
  useEffect(() => {
    // Noted as focus arrives: a key press makes the focused element match
    // :focus-visible before its keydown event, even if a click focused it.
    let focusedByKeyboard = false;
    const onFocusIn = (event: FocusEvent) => {
      focusedByKeyboard =
        event.target instanceof Element &&
        event.target.matches(":focus-visible");
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== " " || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (modalIsOpen()) return; // A dialog is open: space belongs to it.
      const surface = surfaceRef.current;
      if (
        !surface ||
        !spaceBelongsToCanvas(event.target, surface, focusedByKeyboard)
      ) {
        return;
      }
      event.preventDefault();
      // Take focus from a clicked button, so releasing space can't press it.
      surface.focus({ preventScroll: true });
      setSpaceDown(true);
    };
    const release = () => setSpaceDown(false);
    const onKeyUp = (event: globalThis.KeyboardEvent) => {
      if (event.key === " ") release();
    };
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", release);
    };
  }, []);

  const tools = useCanvasTools({
    viewWidth: sceneWidth,
    cameraRef,
    getViewport: () => latest.current.viewport,
    screenPoint,
  });

  const selectedShape =
    selectedCell === null ? null : (shapes[selectedCell] ?? null);
  // Worked out here, so that it follows the camera too.
  const adding =
    tools.altPoint && !panning && !spaceDown
      ? addSpot(
          selectedShape,
          screenToView(camera, viewport, tools.altPoint),
          camera.zoom,
        )
      : null;

  // Dragging with the space bar or the middle button pans.
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const endDrag = () => {
    drag.current = null;
    setPanning(false);
  };
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    setPointerUsed(true);
    surfaceRef.current?.focus({ preventScroll: true });
    const middle = event.button === 1;
    if (!middle && !(event.button === 0 && spaceDown)) {
      tools.onPointerDown(event); // Not a pan: the active tool's gesture.
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    setPanning(true);
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return tools.onPointerMove(event);
    if (d.id !== event.pointerId) return;
    panBy(event.clientX - d.x, event.clientY - d.y);
    d.x = event.clientX;
    d.y = event.clientY;
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id === event.pointerId) endDrag();
    else tools.onPointerUp(event);
  }
  function onPointerCancel(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id === event.pointerId) endDrag();
    else tools.onPointerCancel(event);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const handled = (action: () => void) => {
      event.preventDefault();
      action();
    };
    // V/B/P, Delete and the other global keys live in use-shortcuts.ts. The
    // React root listener runs before the window one, so a key claimed here
    // with preventDefault is skipped there.
    if (event.key === "Backspace") {
      const action = polygonBackspaceAction({
        key: event.key,
        tool,
        hasPolygonDraft: tools.hasPolygonDraft,
        dragging: tools.isDragging(),
      });
      if (action === "undo-point")
        return handled(() => tools.undoPolygonPoint());
      if (action === "swallow") return event.preventDefault();
      return;
    }
    switch (event.key) {
      case "+":
      case "=":
        return handled(() => zoomBy(STEP_ZOOM));
      case "-":
      case "_":
        return handled(() => zoomBy(1 / STEP_ZOOM));
      case "0":
        return handled(fitView);
      case "ArrowLeft":
        return handled(() => panBy(KEY_PAN_PX, 0));
      case "ArrowRight":
        return handled(() => panBy(-KEY_PAN_PX, 0));
      case "ArrowUp":
        return handled(() => panBy(0, KEY_PAN_PX));
      case "ArrowDown":
        return handled(() => panBy(0, -KEY_PAN_PX));
    }
  }

  const transform = `translate(${viewport.width / 2 - camera.center[0] * camera.zoom} ${
    viewport.height / 2 - camera.center[1] * camera.zoom
  }) scale(${camera.zoom})`;
  const cursor = panning
    ? "grabbing"
    : spaceDown
      ? "grab"
      : tool === "box" || tool === "polygon"
        ? "crosshair"
        : undefined;

  return (
    <div className="canvas-area">
      <ToolRail
        tool={tool}
        onTool={setTool}
        percent={zoomPercent(camera.zoom, fit?.zoom ?? camera.zoom)}
        canZoom={limits !== null}
        onZoomIn={() => zoomBy(STEP_ZOOM)}
        onZoomOut={() => zoomBy(1 / STEP_ZOOM)}
        onFit={fitView}
      />
      <div className="canvas">
        <div
          ref={surfaceRef}
          id={CANVAS_ID}
          className="canvas-surface"
          style={{ cursor }}
          data-tool={panning || spaceDown ? "pan" : tool}
          data-adding={adding !== null || undefined}
          data-pointer-used={pointerUsed || undefined}
          tabIndex={0}
          role="group"
          aria-label="Page canvas. Plus and minus zoom, 0 fits the view, arrow keys pan. Polygon: click points, click the first or press Enter to close, Esc cancels, Backspace undoes a point. Hold Shift while drawing, or dragging a polygon point, to move only horizontally or vertically. Hold Alt (Option) and click the outline of the selected polygon to add a point, or press and drag to add and move it. Click a point to select it, Delete removes it."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onLostPointerCapture={onPointerCancel}
          onPointerLeave={tools.onPointerLeave}
          onMouseDown={(e) => {
            // No middle-click autoscroll.
            if (e.button === 1) e.preventDefault();
          }}
          onAuxClick={(e) => e.preventDefault()}
          onKeyDown={onKeyDown}
        >
          <svg
            className="canvas-svg"
            width={viewport.width}
            height={viewport.height}
            aria-hidden="true"
          >
            <g transform={transform}>
              {scene && (
                <CanvasContent
                  scene={scene}
                  states={states}
                  shapes={shapes}
                  selectedCell={selectedCell}
                  hiddenCell={tools.preview?.cell ?? null}
                />
              )}
              {scene && (
                <CellBadges
                  outlines={scene.outlines}
                  zoom={camera.zoom}
                  selectedCell={selectedCell}
                  hiddenCell={tools.preview?.cell ?? null}
                />
              )}
              <ToolOverlay
                tool={tool}
                zoom={camera.zoom}
                viewWidth={sceneWidth}
                draft={tools.draft}
                selected={selectedShape}
                vertex={tools.preview ? tools.preview.vertex : selectedVertex}
                adding={adding?.point ?? null}
                preview={tools.preview?.shape ?? null}
                polygon={tools.polygon}
              />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}
