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
import type { PolygonShape, RectShape, Walkthrough } from "@panelwalker/format";
import type { Camera, Point, Viewport } from "@panelwalker/geometry";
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
  FIT_SIDE_PX,
  type CanvasBox,
  fitCamera,
  heldCamera,
  onlyStripChanged,
  freeCenter,
  resizedCamera,
  shouldRefit,
  type FitKey,
} from "../canvas/fit.js";
import { buildScene, imageWindow } from "../canvas/scene.js";
import { lensAt } from "../canvas/lens.js";
import { CLOSE_PX, rubberBand } from "../canvas/polygon-draft.js";
import { altPress, rectLanding } from "../canvas/select-gesture.js";
import { clampPoint } from "../canvas/shape-edit.js";
import { polygonBackspaceAction, viewUnits } from "../canvas/tools.js";
import { usePreferences } from "../state/app-preferences.js";
import { addPageHint } from "../state/view-text.js";
import { useEditor } from "../state/app-store.js";
import {
  pageOrderOf,
  pageSizesOf,
  selectedVertexIndex,
} from "../state/editor-store.js";
import { modalIsOpen } from "./modal-state.js";
import { listenForSpace } from "./space-key.js";
import { CanvasContent } from "./CanvasContent.js";
import { CellBadges } from "./CellBadges.js";
import {
  BoxOutline,
  DraggedOutline,
  PolygonDraft,
  ToolOverlay,
} from "./ToolOverlay.js";
import { VertexLens } from "./VertexLens.js";
import { BAR_MAIN_ID, closedBarHeight, stripHeight } from "./bar-size.js";
import { CANVAS_ID } from "./canvas-focus.js";
import { useCanvasTools } from "./use-canvas-tools.js";
import { usePageImages } from "./use-page-images.js";
import { usePageReader } from "./use-page-reader.js";
import { NO_ZOOM, setZoomControls } from "./zoom-controls-state.js";

/** Screen pixels moved by one arrow key press. */
const KEY_PAN_PX = 64;
/** Zoom factor of the zoom buttons and the + and - keys. */
const STEP_ZOOM = 1.25;

const INITIAL_CAMERA: Camera = { center: [0.5, 0.5], zoom: 1 };
const NO_VIEWPORT: Viewport = { width: 0, height: 0 };

export function WorkspaceCanvas() {
  const book = useEditor((s) => s.book);
  const walkthrough = useEditor((s) => s.walkthrough);
  const viewIndex = useEditor((s) => s.selectedView);
  const pagesOpen = usePreferences((s) => s.panels.pages);
  const editingPages = useEditor((s) => s.editingPages);
  if (!book || !walkthrough) return null;
  if (walkthrough.views.length === 0) {
    return (
      <div className="canvas canvas-empty">
        <p>
          This walkthrough has no views yet.{" "}
          {addPageHint(pagesOpen, editingPages)} to start.
        </p>
      </div>
    );
  }
  return (
    <CanvasStage book={book} walkthrough={walkthrough} viewIndex={viewIndex} />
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
  const magnifier = usePreferences((s) => s.magnifier);
  const tool = useEditor((s) => s.tool);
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
  /** How much of the top of the canvas the button bar covers while closed. */
  const [top, setTop] = useState(0);
  const cameraRef = useRef(camera);
  const fittedRef = useRef(true);
  const lastFitKey = useRef<FitKey | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [panning, setPanning] = useState(false);
  /** The pointer over the canvas, screen px, while the polygon tool is on. */
  const [hover, setHover] = useState<Point | null>(null);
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
  const fit = useMemo(
    () => fitCamera(content, viewport, { top, side: FIT_SIDE_PX }),
    [content, viewport, top],
  );
  const limits: ZoomLimits | null = useMemo(
    () => (fit ? zoomLimits(fit.zoom) : null),
    [fit],
  );

  // The latest values, for event handlers that outlive a render.
  const latest = useRef({ content, fit, limits, viewport, top });
  useLayoutEffect(() => {
    latest.current = { content, fit, limits, viewport, top };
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

  // Measure the area and what the button bar covers of it, and follow both.
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const measure = () => {
      setTop(closedBarHeight());
      setViewport((old) =>
        old.width === surface.clientWidth && old.height === surface.clientHeight
          ? old
          : { width: surface.clientWidth, height: surface.clientHeight },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(surface);
    const bar = document.getElementById(BAR_MAIN_ID);
    if (bar) observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  const viewObject = walkthrough.views[viewIndex];
  /** What the camera was last set for. */
  const lastBox = useRef<CanvasBox | null>(null);
  const lastFit = useRef<Camera | null>(null);
  // Fit when the book, the selected view or its layout changes. A cell edit
  // leaves the camera alone. When only the size changes, stay fitted or keep
  // the camera; but when that is only for a row of the button bar's strip, the
  // page stays where it is on screen.
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!fit || !surface) return; // Zero-size: try again when there is room.
    const sameFit = lastFit.current === fit;
    lastFit.current = fit;
    const before = lastBox.current;
    const { top, width, height } = surface.getBoundingClientRect();
    const box = { top, width, height, strip: stripHeight() };
    lastBox.current = box;
    const key: FitKey = { book, viewIndex, view: viewObject, layoutKey };
    if (shouldRefit(lastFitKey.current, key)) {
      lastFitKey.current = key;
      fittedRef.current = true;
      setCamera(fit);
    } else if (sameFit) {
      return;
    } else if (before && onlyStripChanged(before, box)) {
      setCamera(heldCamera(cameraRef.current, before, box));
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
      const { content, limits, viewport, top } = latest.current;
      if (!limits) return;
      moveCamera(
        zoomAtScreenPoint(
          cameraRef.current,
          viewport,
          content,
          limits,
          factor,
          at ?? freeCenter(viewport, top),
        ),
      );
    },
    [moveCamera],
  );
  /** Pans by screen pixels. Returns false if the limits kept it in place. */
  const panBy = useCallback(
    (dx: number, dy: number): boolean => {
      const { content, limits, viewport } = latest.current;
      if (!limits) return false;
      const { center } = cameraRef.current;
      const next = panCamera(
        cameraRef.current,
        viewport,
        content,
        limits,
        dx,
        dy,
      );
      moveCamera(next);
      return next.center[0] !== center[0] || next.center[1] !== center[1];
    },
    [moveCamera],
  );
  const fitView = useCallback(() => {
    const { fit } = latest.current;
    if (!fit) return;
    fittedRef.current = true;
    setCamera(fit);
  }, [setCamera]);

  const zoomIn = useCallback(() => zoomBy(STEP_ZOOM), [zoomBy]);
  const zoomOut = useCallback(() => zoomBy(1 / STEP_ZOOM), [zoomBy]);

  // Publish the zoom for the buttons, which are outside the canvas.
  const percent = zoomPercent(camera.zoom, fit?.zoom ?? camera.zoom);
  const canZoom = limits !== null;
  useLayoutEffect(() => {
    setZoomControls({ percent, canZoom, zoomIn, zoomOut, fit: fitView });
  }, [percent, canZoom, zoomIn, zoomOut, fitView]);
  useLayoutEffect(() => () => setZoomControls(NO_ZOOM), []);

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

  // Space turns a drag into a pan. In a dialog, space belongs to the dialog.
  useEffect(
    () =>
      listenForSpace(
        () => (modalIsOpen() ? null : surfaceRef.current),
        setSpaceDown,
      ),
    [],
  );

  const tools = useCanvasTools({
    viewWidth: sceneWidth,
    cameraRef,
    getViewport: () => latest.current.viewport,
    screenPoint,
    panBy,
  });

  const selectedShape =
    selectedCell === null ? null : (shapes[selectedCell] ?? null);
  // Worked out here, so that it follows the camera too.
  const alted =
    tools.altPoint && !panning && !spaceDown
      ? altPress(
          selectedShape,
          screenToView(camera, viewport, tools.altPoint),
          camera.zoom,
        )
      : null;

  const polygon = tools.polygon && {
    points: tools.polygon.points,
    band: rubberBand(
      tools.polygon.points,
      screenToView(camera, viewport, tools.polygon.pointer),
      sceneWidth,
      viewUnits(CLOSE_PX, camera.zoom),
      viewUnits(1, camera.zoom),
      tools.polygon.lock,
    ),
  };

  // The vertex, box corner or box edge being placed or moved: the pointer, and
  // where it will land.
  const dragged = tools.preview;
  const aim = (): { pointer: Point; landing: Point } | null => {
    if (panning || spaceDown) return null;
    if (dragged) {
      const { shape, vertex, handle, pointer } = dragged;
      if (handle) {
        const at = screenToView(camera, viewport, pointer);
        return {
          pointer,
          landing: rectLanding(shape as RectShape, handle, at),
        };
      }
      const landing = vertex !== null && (shape as PolygonShape).points[vertex];
      return landing ? { pointer, landing } : null;
    }
    if (tools.draft) {
      return { pointer: tools.draft.pointer, landing: tools.draft.corner };
    }
    if (tool === "select" || !hover) return null;
    if (polygon && tools.polygon) {
      const { pointer } = tools.polygon;
      return polygon.band && { pointer, landing: polygon.band.to };
    }
    const at = screenToView(camera, viewport, hover);
    return { pointer: hover, landing: clampPoint(at, sceneWidth) };
  };
  const aimed = aim();
  const lens =
    magnifier.visible && aimed && limits
      ? lensAt({
          ...aimed,
          viewport,
          zoom: camera.zoom,
          maxZoom: limits.max,
          zoomRatio: magnifier.zoom,
        })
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
    setHover(
      tool !== "select" ? screenPoint(event.clientX, event.clientY) : null,
    );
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
        return handled(zoomIn);
      case "-":
      case "_":
        return handled(zoomOut);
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
    <div className="canvas">
      <div
        ref={surfaceRef}
        id={CANVAS_ID}
        className="canvas-surface"
        style={{ cursor }}
        data-tool={panning || spaceDown ? "pan" : tool}
        data-adding={alted !== null || undefined}
        data-pointer-used={pointerUsed || undefined}
        tabIndex={0}
        role="group"
        aria-label="Page canvas. Plus and minus zoom, 0 fits the view, arrow keys pan. Polygon: click points, click the first or press Enter to close, Esc cancels, Backspace undoes a point. Hold Shift while drawing, or dragging a polygon point, to move only horizontally or vertically. Hold Alt (Option) and click the outline of the selected polygon to add a point, or press and drag to add and move it. Do the same on a corner of the selected box to turn it into a polygon. Click a point to select it, Delete removes it."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onPointerCancel}
        onPointerLeave={() => {
          setHover(null);
          tools.onPointerLeave();
        }}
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
              draft={tools.draft?.rect ?? null}
              selected={selectedShape}
              vertex={tools.preview ? tools.preview.vertex : selectedVertex}
              adding={alted && !alted.corner ? alted.point : null}
              converting={alted?.corner ?? null}
              preview={tools.preview?.shape ?? null}
              polygon={polygon}
            />
          </g>
        </svg>
      </div>
      {lens && scene && (
        <VertexLens lens={lens}>
          <CanvasContent
            scene={scene}
            states={states}
            shapes={shapes}
            selectedCell={selectedCell}
            hiddenCell={dragged?.cell ?? null}
          />
          {dragged && (
            <DraggedOutline shape={dragged.shape} viewWidth={sceneWidth} />
          )}
          {tools.draft && <BoxOutline rect={tools.draft.rect} />}
          {polygon && <PolygonDraft draft={polygon} zoom={lens.camera.zoom} />}
        </VertexLens>
      )}
    </div>
  );
}
