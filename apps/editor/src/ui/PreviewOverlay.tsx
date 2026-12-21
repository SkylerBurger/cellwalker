import { useEffect, useRef } from "react";
import type { Walkthrough } from "@cellwalker/format";
import { attachInput, Reader } from "@cellwalker/player";
import type { LoadedBook } from "../book/load-book.js";
import {
  previewBook,
  previewStartStep,
  selectionFromPosition,
  type PreviewSelection,
} from "../preview/preview-book.js";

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
 * button call `onClose` with the view and cell last shown; load errors call
 * `onError` first and close with null.
 */
export function PreviewOverlay({
  request,
  onClose,
  onError,
}: {
  request: PreviewRequest;
  onClose(selection: PreviewSelection | null): void;
  onError(message: string): void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handlers = useRef({ onClose, onError });
  useEffect(() => {
    handlers.current = { onClose, onError };
  });
  // The latest guided position; a ref, so stepping does not re-render.
  const lastSelection = useRef<PreviewSelection | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!dialog || !stage || !canvas) return;
    if (!dialog.open) dialog.showModal();

    let alive = true;
    lastSelection.current = null;
    const reader = new Reader({
      canvas,
      // A preview never switches to page mode, so it need not read every size.
      measureAtLoad: false,
      onEvent: (event) => {
        const selection = selectionFromPosition(event);
        if (selection) lastSelection.current = selection;
      },
    });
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
        handlers.current.onClose(null);
      }
    })();

    return () => {
      alive = false;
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
        onClose(lastSelection.current);
      }}
    >
      <div ref={stageRef} className="preview-stage">
        <canvas ref={canvasRef} className="preview-canvas" />
      </div>
      <button
        type="button"
        className="button preview-close"
        onClick={() => onClose(lastSelection.current)}
        autoFocus
      >
        Close
      </button>
    </dialog>
  );
}
