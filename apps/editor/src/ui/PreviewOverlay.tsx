import { Redo2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PolygonShape, Walkthrough } from "@panelwalker/format";
import type { Camera, Viewport } from "@panelwalker/geometry";
import {
  attachInput,
  CanvasRenderer,
  Reader,
  type ViewTransform,
} from "@panelwalker/player";
import { altPress } from "../canvas/select-gesture.js";
import type { LoadedBook } from "../book/load-book.js";
import { updateCellShape, type EditResult } from "../model/index.js";
import {
  isPreviewEscape,
  previewBook,
  previewChrome,
  previewEditTarget,
  previewStartStep,
  type PreviewEditTarget,
  selectionFromPosition,
  type PreviewSelection,
  type PreviewSource,
} from "../preview/preview-book.js";
import {
  cameraOf,
  constrainEditCamera,
  panEditCamera,
  zoomEditCamera,
} from "../preview/preview-camera.js";
import {
  afterEdit,
  afterStep,
  NO_HISTORY,
  type PreviewHistory,
} from "../preview/preview-history.js";
import { attachEditInput } from "../preview/preview-input.js";
import { preferencesStore, usePreferences } from "../state/app-preferences.js";
import type { Notice } from "../state/editor-store.js";
import { withoutVertex } from "../state/vertex-actions.js";
import { fullscreen } from "./fullscreen.js";
import { FullscreenButton } from "./FullscreenButton.js";
import { IconButton } from "./IconButton.js";
import {
  PreviewEditLayer,
  type PreviewEditControl,
} from "./PreviewEditLayer.js";
import {
  isDeleteKey,
  isFullscreenKey,
  isRedoKey,
  isUndoKey,
  shortcutKeys,
} from "./shortcuts.js";
import { listenForSpace } from "./space-key.js";
import { Toast } from "./Toast.js";
import { useAltHover } from "./use-alt-hover.js";
import { useLensScene } from "./use-lens-scene.js";

/** Null without a 2D context: the reader then fails to load and says why. */
function createRenderer(canvas: HTMLCanvasElement): CanvasRenderer | null {
  try {
    return new CanvasRenderer(canvas);
  } catch {
    return null;
  }
}

export interface PreviewRequest {
  book: LoadedBook;
  /** Where its pages come from, as they were when the preview was opened. */
  source: PreviewSource;
  /** The working walkthrough when the preview was opened. */
  walkthrough: Walkthrough;
  view: number;
  cell: number | null;
}

/**
 * A full-window preview that plays the walkthrough snapshot with the shared
 * player. It is a native modal dialog, so the editor behind it is inert and
 * its keyboard shortcuts stand down (see `modalIsOpen`). Esc and the Close
 * button call `onClose` with the view and cell last shown and the walkthrough
 * Preview last showed; load errors call `onError` first and close with null.
 * "Edit shape" shows handles on the current polygon or rect cell (the button
 * then reads "Done", Close is hidden, and Esc leaves edit mode first); each drag
 * goes to `onEdit`, which applies it to the editor and returns the editor's new
 * walkthrough (null if nothing was applied), and Preview shows it with the
 * camera where it was. Leaving edit mode returns to the cell's normal framing.
 * While editing, input moves
 * only the camera, freely and with the canvas's controls: nothing changes cell.
 * A slider also fades the mask, to show the artwork around the cell. A click
 * selects a polygon's vertex, Delete removes it, and Alt adds one or
 * turns a box into a polygon.
 * Undo and redo go through `onHistory`, which returns the editor's walkthrough
 * after the step; they cover only the edits made since "Edit shape".
 */
export function PreviewOverlay({
  request,
  onClose,
  onError,
  onEdit,
  onHistory,
}: {
  request: PreviewRequest;
  onClose(selection: PreviewSelection | null, lastShown: Walkthrough): void;
  onError(message: string): void;
  onEdit(result: EditResult): Walkthrough | null;
  onHistory(step: "undo" | "redo"): Walkthrough | null;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  // The page and the handles over it, without the buttons.
  const surfaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const handlers = useRef({ onClose, onError, onEdit, onHistory });
  useEffect(() => {
    handlers.current = { onClose, onError, onEdit, onHistory };
  });
  // The latest guided position; a ref, so stepping does not re-render.
  const lastSelection = useRef<PreviewSelection | null>(null);
  const readerRef = useRef<Reader | null>(null);
  // The stage's size in CSS px, as last given to the reader.
  const size = useRef<Viewport>({ width: 0, height: 0 });
  // Sets the mask's opacity and redraws.
  const fadeMask = useRef<(opacity: number) => void>(() => {});
  // The walkthrough Preview last showed: the snapshot, then each edit's result.
  const shown = useRef<Walkthrough>(request.walkthrough);
  const [shownDoc, setShownDoc] = useState(request.walkthrough);
  const editControl = useRef<PreviewEditControl>({
    dragging: false,
    cancel: () => {},
  });
  const [editing, setEditing] = useState(false);
  const [spaceDown, setSpaceDown] = useState(false);
  const [panning, setPanning] = useState(false);
  const [guided, setGuided] = useState(false);
  // Here and not in the edit layer, which is gone while the camera moves.
  const [selectedVertex, setSelectedVertex] = useState<number | null>(null);
  // The ref is what counts, so that a fast key repeat never reads an old value
  // and undoes too much; the state is for the buttons.
  const historyRef = useRef<PreviewHistory>(NO_HISTORY);
  const [history, setHistory] = useState<PreviewHistory>(NO_HISTORY);
  const updateHistory = (next: PreviewHistory) => {
    historyRef.current = next;
    setHistory(next);
  };
  // Preview's own toast: the page's would be behind this dialog.
  const [toast, setToast] = useState<Notice | null>(null);
  const showToast = (text: string) =>
    setToast((prev) => ({ id: (prev?.id ?? 0) + 1, text }));
  const dismissToast = useCallback(
    (id: number) => setToast((prev) => (prev?.id === id ? null : prev)),
    [],
  );
  const [selection, setSelection] = useState<PreviewSelection | null>(null);
  // Null while the camera moves; handles are drawn only at rest.
  const [transform, setTransform] = useState<ViewTransform | null>(null);

  const maskOpacity = usePreferences((s) => s.previewMaskOpacity);
  const magnifier = usePreferences((s) => s.magnifier.visible);
  const maskPercent = Math.round(maskOpacity * 100);

  // Set once Preview is closing, so a native close that follows is ignored.
  const closing = useRef(false);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    handlers.current.onClose(lastSelection.current, shown.current);
  };
  const editTarget = guided
    ? previewEditTarget(request.source, shownDoc, selection)
    : null;
  const editable = editTarget !== null;
  const target = editing && transform ? editTarget : null;
  // Loaded when editing starts, so the magnifier is ready for the first drag.
  const lensScene = useLensScene(
    request,
    shownDoc,
    magnifier && editing && editTarget ? editTarget.viewIndex : null,
  );
  const alt = useAltHover(
    () =>
      editing &&
      (editTarget?.shape.type === "polygon" ||
        editTarget?.shape.type === "rect"),
    () => editControl.current.dragging,
  );
  const alted =
    target && transform && alt.point && !panning && !spaceDown
      ? altPress(
          target.shape,
          transform.screenToView(alt.point),
          transform.zoom,
        )
      : null;
  const adding =
    alted && !alted.corner && transform
      ? transform.viewToScreen(alted.point)
      : null;
  // For the reader's effect: the cell being edited, or null when not editing.
  const editingTarget = useRef<PreviewEditTarget | null>(null);
  useEffect(() => {
    editingTarget.current = editing ? editTarget : null;
  });
  const chrome = previewChrome({
    editing,
    editable,
    dragging: false,
    vertexSelected: selectedVertex !== null,
  });

  const startEditing = () => {
    const reader = readerRef.current;
    if (!reader || !editTarget) return;
    // Cancel a mode switch, then a step still waiting for its pages: either
    // would take the cell away later.
    void reader.setMode("guided");
    reader.goTo(editTarget.stepIndex);
    setSelectedVertex(null);
    updateHistory(NO_HISTORY);
    setEditing(true);
  };
  const stopEditing = () => {
    setEditing(false);
    setSelectedVertex(null);
    setToast(null);
    readerRef.current?.resetZoom();
    readerRef.current?.settleZoom();
  };

  /**
   * Changes the editor's walkthrough with `change`, shows the result with the
   * camera where it was, and selects `vertex`. Returns whether it changed.
   */
  const changeShape = (
    change: () => Walkthrough | null,
    vertex: number | null,
  ): boolean => {
    const reader = readerRef.current;
    const resting = reader?.restingTransform();
    if (!reader || !resting) return false;
    const next = change();
    if (!next || next === shown.current) return false;
    const after = previewEditTarget(request.source, next, selection);
    if (!after) return true;
    shown.current = next;
    // The edit reframes the cell; put the camera back where it was.
    const camera = cameraOf(resting, size.current);
    reader.replaceWalkthrough(next, after.stepIndex);
    reader.setCamera(camera);
    reader.settleZoom();
    setShownDoc(next);
    setSelectedVertex(vertex);
    setToast(null); // It was about the shape before this edit.
    return true;
  };

  const applyEdit = (result: EditResult, vertex: number | null) => {
    if (changeShape(() => handlers.current.onEdit(result), vertex)) {
      updateHistory(afterEdit(historyRef.current));
    }
  };

  const stepHistory = (step: "undo" | "redo") => {
    const next = afterStep(historyRef.current, step);
    if (!next || editControl.current.dragging) return;
    if (changeShape(() => handlers.current.onHistory(step), null)) {
      updateHistory(next);
    }
  };

  /** With no vertex selected it does nothing: the cell itself is safe here. */
  const deleteVertex = () => {
    if (!editTarget || selectedVertex === null) return;
    if (editTarget.shape.type !== "polygon") return;
    const removed = withoutVertex(
      editTarget.shape as PolygonShape,
      selectedVertex,
    );
    if ("refused" in removed) return showToast(removed.refused);
    applyEdit(
      updateCellShape(
        shownDoc,
        editTarget.viewIndex,
        editTarget.cellIndex,
        removed.shape,
      ),
      removed.select,
    );
  };

  const editKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    const step = isUndoKey(event) ? "undo" : isRedoKey(event) ? "redo" : null;
    if (!step && !isDeleteKey(event)) return;
    event.preventDefault();
    if (step) return stepHistory(step);
    if (event.repeat || editControl.current.dragging) return;
    deleteVertex();
  };
  const latestEditKey = useRef(editKey);
  useEffect(() => {
    latestEditKey.current = editKey;
  });
  // On the window, as a click on the page may leave focus outside the dialog.
  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (event: KeyboardEvent) => latestEditKey.current(event);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editing]);

  // Esc steps out one level: drag, vertex selection, edit mode, then Preview.
  const escape = () => {
    const { escAction } = previewChrome({
      editing,
      editable,
      dragging: editControl.current.dragging,
      vertexSelected: selectedVertex !== null,
    });
    if (escAction === "cancel-drag") editControl.current.cancel();
    else if (escAction === "drop-vertex") setSelectedVertex(null);
    else if (escAction === "exit-edit") stopEditing();
    else close();
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!dialog || !stage || !canvas) return;
    if (!dialog.open) {
      dialog.showModal();
      // The browser focuses the first button, which is not Close.
      closeRef.current?.focus();
    }

    let alive = true;
    closing.current = false;
    lastSelection.current = null;
    shown.current = request.walkthrough;
    setShownDoc(request.walkthrough);
    setEditing(false);
    setSelectedVertex(null);
    setToast(null);
    setGuided(false);
    setSelection(null);
    setTransform(null);
    const renderer = createRenderer(canvas);
    const reader = new Reader({
      canvas,
      ...(renderer && { renderer }),
      // A preview never switches to page mode, so it need not read every size.
      measureAtLoad: false,
      onEvent: (event) => {
        const position = selectionFromPosition(event);
        if (position) {
          lastSelection.current = position;
          setGuided(true);
          setSelection((prev) =>
            prev?.view === position.view && prev.cell === position.cell
              ? prev
              : position,
          );
        } else if (event.type === "mode") {
          // The previous player's transform is stale; wait for the new
          // player's first camera-settled before drawing handles.
          setTransform(null);
          setGuided(event.mode === "guided");
        } else if (event.type === "loaded") {
          setTransform(null);
        } else if (event.type === "camera-moving") {
          setTransform(null);
        } else if (event.type === "camera-settled") {
          setTransform(reader.restingTransform());
        }
      },
    });
    readerRef.current = reader;
    const applySize = () => {
      const before = size.current;
      const rect = stage.getBoundingClientRect();
      const width = Math.max(0, Math.floor(rect.width * 100) / 100);
      const height = Math.max(0, Math.floor(rect.height * 100) / 100);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const editTarget = editingTarget.current;
      const resting = editTarget && reader.restingTransform();
      reader.resize(width, height, window.devicePixelRatio || 1);
      size.current = { width, height };
      // A resize returns to the fit; while editing, the camera stays put.
      if (resting && width > 0 && height > 0) {
        reader.setCamera(
          constrainEditCamera(
            cameraOf(resting, before),
            size.current,
            editTarget,
          ),
        );
        reader.settleZoom();
      }
    };
    applySize();
    fadeMask.current = (opacity) => {
      if (!renderer || renderer.maskOpacity === opacity) return;
      renderer.maskOpacity = opacity;
      // Resizing to the same size redraws, and keeps the zoom.
      applySize();
    };
    const observer = new ResizeObserver(applySize);
    observer.observe(stage);
    window.addEventListener("resize", applySize);
    // The editor's own F stands down here. On the window, as a click on the
    // page may leave focus outside the dialog.
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isFullscreenKey(event) || event.repeat) return;
      // A drag would lose its place.
      if (!editControl.current.dragging) void fullscreen.toggle();
    };
    window.addEventListener("keydown", onKeyDown);

    const { source, walkthrough, view, cell } = request;
    void (async () => {
      try {
        await reader.load(previewBook(source, walkthrough));
        if (!alive) return;
        const start = previewStartStep(source, walkthrough, view, cell);
        if (reader.stepCount > 0) reader.goTo(start);
      } catch (error) {
        if (!alive) return;
        const detail = error instanceof Error ? ` ${error.message}` : "";
        handlers.current.onError(`The preview could not be shown.${detail}`);
        handlers.current.onClose(null, request.walkthrough);
      }
    })();

    return () => {
      alive = false;
      readerRef.current = null;
      fadeMask.current = () => {};
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", applySize);
      observer.disconnect();
      reader.destroy();
    };
  }, [request]);

  /** Pans for a handle drag. Returns the new transform, or null at the limit. */
  const panForDrag = (dx: number, dy: number): ViewTransform | null => {
    const reader = readerRef.current;
    const resting = reader?.restingTransform();
    if (!reader || !resting || !editTarget) return null;
    const viewport = size.current;
    const camera = cameraOf(resting, viewport);
    const next = panEditCamera(camera, viewport, editTarget, dx, dy);
    if (
      next.center[0] === camera.center[0] &&
      next.center[1] === camera.center[1]
    ) {
      return null;
    }
    reader.setCamera(next);
    return reader.restingTransform();
  };

  // After the effect above, which makes the reader this one drives. While
  // editing, the reader's own input is off, so nothing can change the cell.
  useEffect(() => {
    const stage = stageRef.current;
    const surface = surfaceRef.current;
    const reader = readerRef.current;
    if (!stage || !surface || !reader) return;
    if (!editing) return attachInput(stage, reader);

    const move = (
      next: (
        camera: Camera,
        viewport: Viewport,
        cell: PreviewEditTarget,
      ) => Camera,
    ) => {
      const resting = reader.restingTransform();
      const cell = editingTarget.current;
      if (!resting || !cell) return;
      const viewport = size.current;
      reader.setCamera(next(cameraOf(resting, viewport), viewport, cell));
    };
    let space = false;
    const stopSpace = listenForSpace(
      () => surface,
      (down) => {
        space = down;
        setSpaceDown(down);
      },
    );
    const detach = attachEditInput(surface, {
      viewport: () => size.current,
      panBy: (dx, dy) =>
        move((camera, viewport, cell) =>
          panEditCamera(camera, viewport, cell, dx, dy),
        ),
      zoomAt: (point, factor) =>
        move((camera, viewport, cell) =>
          zoomEditCamera(camera, viewport, cell, factor, point),
        ),
      settle: () => reader.settleZoom(),
      spaceHeld: () => space,
      handleDragging: () => editControl.current.dragging,
      onPanning: setPanning,
      // The edit layer never sees a touch off the handles, which may pan.
      onTap: () => setSelectedVertex(null),
    });
    return () => {
      stopSpace();
      detach();
      setSpaceDown(false);
    };
  }, [editing, request]);

  // Likewise: it changes the renderer made there.
  useEffect(() => {
    fadeMask.current(editing ? maskOpacity : 1);
  }, [editing, maskOpacity]);

  const background =
    request.walkthrough.views[request.view]?.background ??
    request.walkthrough.defaults?.background ??
    "#000000";

  return (
    <dialog
      ref={dialogRef}
      className="preview-overlay"
      aria-label="Preview"
      style={{ background }}
      // Esc is taken on keydown: preventDefault stops the browser firing
      // `cancel`, whose second press (no user activation between) cannot be
      // prevented and would close the dialog natively.
      onKeyDown={(event) => {
        if (!isPreviewEscape(event.nativeEvent)) return;
        event.preventDefault();
        escape();
      }}
      // Fallback for a cancel that still arrives (close request, Android back).
      onCancel={(event) => {
        // Close by unmounting, so the parent stays in charge.
        event.preventDefault();
        escape();
      }}
      // Closed natively while still mounted: close through the parent.
      onClose={close}
    >
      <div
        ref={surfaceRef}
        className="preview-surface"
        data-adding={alted !== null || undefined}
        data-pan={panning ? "active" : spaceDown ? "ready" : undefined}
        tabIndex={-1}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          alt.move(
            event,
            [event.clientX - rect.left, event.clientY - rect.top],
            !editControl.current.dragging,
          );
        }}
        onPointerLeave={alt.leave}
      >
        <div ref={stageRef} className="preview-stage">
          <canvas ref={canvasRef} className="preview-canvas" />
        </div>
        {target && transform && (
          <PreviewEditLayer
            key={`${target.viewIndex}:${target.cellIndex}`}
            target={target}
            doc={shownDoc}
            transform={transform}
            controlRef={editControl}
            surfaceRef={surfaceRef}
            selectedVertex={selectedVertex}
            adding={adding}
            converting={alted?.corner ?? null}
            lensScene={lensScene}
            onSelectVertex={setSelectedVertex}
            onCommit={applyEdit}
            onPan={panForDrag}
            onPanEnd={() => readerRef.current?.settleZoom()}
          />
        )}
      </div>
      <div className="preview-actions">
        {editing && (
          <label className="preview-mask">
            Mask
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={maskPercent}
              aria-label="Mask opacity"
              aria-valuetext={`${maskPercent}%`}
              onChange={(event) =>
                preferencesStore
                  .getState()
                  .updatePreviewMaskOpacity(event.target.valueAsNumber / 100)
              }
            />
            <output aria-hidden="true">{maskPercent}%</output>
          </label>
        )}
        {editing && (
          <>
            <IconButton
              className="button button-icon preview-button"
              label="Undo"
              icon={Undo2}
              keys={shortcutKeys("undo")}
              unavailable={history.undo === 0}
              onClick={() => stepHistory("undo")}
            />
            <IconButton
              className="button button-icon preview-button"
              label="Redo"
              icon={Redo2}
              keys={shortcutKeys("redo")}
              unavailable={history.redo === 0}
              onClick={() => stepHistory("redo")}
            />
          </>
        )}
        {chrome.toggleLabel && (
          <button
            type="button"
            className="button preview-button"
            onClick={() => (editing ? stopEditing() : startEditing())}
          >
            {chrome.toggleLabel}
          </button>
        )}
        <FullscreenButton className="button button-icon preview-button" />
        {/* Hidden while editing, so a stray click can't close Preview. */}
        <button
          ref={closeRef}
          type="button"
          className="button preview-button"
          hidden={!chrome.showClose}
          onClick={close}
        >
          Close
        </button>
      </div>
      <Toast book={null} toast={toast} onToastDone={dismissToast} />
    </dialog>
  );
}
