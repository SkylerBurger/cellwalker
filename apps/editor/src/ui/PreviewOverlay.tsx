import { useEffect, useRef } from "react";
import type { Walkthrough } from "@cellwalker/format";
import { attachInput, Reader } from "@cellwalker/player";
import type { LoadedBook } from "../book/load-book.js";
import { previewBook, previewStartStep } from "../preview/preview-book.js";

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
 * button call `onClose`; load errors call `onError` first.
 */
export function PreviewOverlay({
  request,
  onClose,
  onError,
}: {
  request: PreviewRequest;
  onClose(): void;
  onError(message: string): void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handlers = useRef({ onClose, onError });
  useEffect(() => {
    handlers.current = { onClose, onError };
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!dialog || !stage || !canvas) return;
    if (!dialog.open) dialog.showModal();

    let alive = true;
    const reader = new Reader({ canvas });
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
        handlers.current.onClose();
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
        onClose();
      }}
    >
      <div ref={stageRef} className="preview-stage">
        <canvas ref={canvasRef} className="preview-canvas" />
      </div>
      <button
        type="button"
        className="button preview-close"
        onClick={onClose}
        autoFocus
      >
        Close
      </button>
    </dialog>
  );
}
