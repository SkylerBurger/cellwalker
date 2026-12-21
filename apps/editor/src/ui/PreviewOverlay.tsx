import { useEffect, useRef, useState } from "react";
import type { Walkthrough } from "@cellwalker/format";
import { attachInput, Reader, type ViewTransform } from "@cellwalker/player";
import type { LoadedBook } from "../book/load-book.js";
import type { EditResult } from "../model/index.js";
import {
  previewBook,
  previewChrome,
  previewEditTarget,
  previewStartStep,
  selectionFromPosition,
  type PreviewSelection,
} from "../preview/preview-book.js";

import {
  PreviewEditLayer,
  type PreviewEditControl,
} from "./PreviewEditLayer.js";

export interface PreviewRequest {
  book: LoadedBook;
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
 * walkthrough (null if nothing was applied), and Preview snaps to it.
 */
export function PreviewOverlay({
  request,
  onClose,
  onError,
  onEdit,
}: {
  request: PreviewRequest;
  onClose(selection: PreviewSelection | null, lastShown: Walkthrough): void;
  onError(message: string): void;
  onEdit(result: EditResult): Walkthrough | null;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handlers = useRef({ onClose, onError, onEdit });
  useEffect(() => {
    handlers.current = { onClose, onError, onEdit };
  });
  // The latest guided position; a ref, so stepping does not re-render.
  const lastSelection = useRef<PreviewSelection | null>(null);
  const readerRef = useRef<Reader | null>(null);
  // The walkthrough Preview last showed: the snapshot, then each edit's result.
  const shown = useRef<Walkthrough>(request.walkthrough);
  const [shownDoc, setShownDoc] = useState(request.walkthrough);
  const editControl = useRef<PreviewEditControl>({
    dragging: false,
    cancel: () => {},
  });
  const [editing, setEditing] = useState(false);
  const [guided, setGuided] = useState(false);
  const [selection, setSelection] = useState<PreviewSelection | null>(null);
  // Null while the camera moves; handles are drawn only at rest.
  const [transform, setTransform] = useState<ViewTransform | null>(null);

  const close = () =>
    handlers.current.onClose(lastSelection.current, shown.current);
  const editTarget = guided
    ? previewEditTarget(request.book.cbz, shownDoc, selection)
    : null;
  const editable = editTarget !== null;
  const target = editing && transform ? editTarget : null;
  const chrome = previewChrome({
    editing,
    editable,
    dragging: false,
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!dialog || !stage || !canvas) return;
    if (!dialog.open) dialog.showModal();

    let alive = true;
    lastSelection.current = null;
    shown.current = request.walkthrough;
    setShownDoc(request.walkthrough);
    setEditing(false);
    setGuided(false);
    setSelection(null);
    setTransform(null);
    const reader = new Reader({
      canvas,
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
          setGuided(event.mode === "guided");
        } else if (event.type === "camera-moving") {
          setTransform(null);
        } else if (event.type === "camera-settled") {
          setTransform(reader.restingTransform());
        }
      },
    });
    readerRef.current = reader;
    const applySize = () => {
      const rect = stage.getBoundingClientRect();
      const width = Math.max(0, Math.floor(rect.width * 100) / 100);
      const height = Math.max(0, Math.floor(rect.height * 100) / 100);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      reader.resize(width, height, window.devicePixelRatio || 1);
    };
    applySize();
    const observer = new ResizeObserver(applySize);
    observer.observe(stage);
    window.addEventListener("resize", applySize);
    const detachInput = attachInput(stage, reader);

    const { book, walkthrough, view, cell } = request;
    void (async () => {
      try {
        await reader.load(previewBook(book.cbz, walkthrough));
        if (!alive) return;
        const start = previewStartStep(book.cbz, walkthrough, view, cell);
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
      detachInput();
      window.removeEventListener("resize", applySize);
      observer.disconnect();
      reader.destroy();
    };
  }, [request]);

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
      onCancel={(event) => {
        // Close by unmounting, so the parent stays in charge.
        event.preventDefault();
        // Esc steps out one level: drag, then edit mode, then Preview.
        const { escAction } = previewChrome({
          editing,
          editable,
          dragging: editControl.current.dragging,
        });
        if (escAction === "cancel-drag") editControl.current.cancel();
        else if (escAction === "exit-edit") setEditing(false);
        else close();
      }}
    >
      <div ref={stageRef} className="preview-stage">
        <canvas ref={canvasRef} className="preview-canvas" />
      </div>
      {target && transform && (
        <PreviewEditLayer
          target={target}
          doc={shownDoc}
          transform={transform}
          controlRef={editControl}
          onCommit={(result) => {
            const next = handlers.current.onEdit(result);
            const reader = readerRef.current;
            if (!next || next === shown.current || !reader) return;
            const after = previewEditTarget(request.book.cbz, next, selection);
            if (!after) return;
            shown.current = next;
            reader.replaceWalkthrough(next, after.stepIndex);
            setShownDoc(next);
          }}
        />
      )}
      <div className="preview-actions">
        {chrome.toggleLabel && (
          <button
            type="button"
            className="button preview-button"
            onClick={() => setEditing((on) => !on)}
          >
            {chrome.toggleLabel}
          </button>
        )}
        {/* Kept mounted (hidden while editing) so autoFocus only runs on open
            and Done keeps focus on the toggle. */}
        <button
          type="button"
          className="button preview-button"
          hidden={!chrome.showClose}
          onClick={close}
          autoFocus
        >
          Close
        </button>
      </div>
    </dialog>
  );
}
