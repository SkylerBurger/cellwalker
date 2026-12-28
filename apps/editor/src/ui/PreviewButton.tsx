import { Play } from "lucide-react";
import { useState } from "react";
import { previewSource } from "../book/page-source.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { pageOrderOf } from "../state/editor-store.js";
import { shouldRestoreSelection } from "../preview/preview-book.js";
import { PreviewOverlay, type PreviewRequest } from "./PreviewOverlay.js";

/** Opens a preview of the working walkthrough, at the selected cell. */
export function PreviewButton() {
  const book = useEditor((s) => s.book);
  const walkthrough = useEditor((s) => s.walkthrough);
  const previewOpen = useEditor((s) => s.previewOpen);
  const [request, setRequest] = useState<PreviewRequest | null>(null);

  // Take the snapshot when the store opens the preview (button or shortcut),
  // and drop it when the store closes it.
  if (previewOpen && !request) {
    const state = editorStore.getState();
    if (state.book && state.walkthrough) {
      setRequest({
        book: state.book,
        source: previewSource(state.book.cbz, pageOrderOf(state), state),
        walkthrough: state.walkthrough,
        view: state.selectedView,
        cell: state.selectedCell,
      });
    }
  } else if (!previewOpen && request) {
    setRequest(null);
  }

  const shown = request && request.book === book ? request : null;
  return (
    <>
      <button
        type="button"
        className="button button-labelled"
        disabled={!book || !walkthrough || walkthrough.views.length === 0}
        aria-haspopup="dialog"
        onClick={() => editorStore.getState().openPreview()}
      >
        <Play className="icon" aria-hidden="true" />
        <span className="preview-label">Preview</span>
      </button>
      {shown && (
        <PreviewOverlay
          request={shown}
          onEdit={(result) => {
            const before = editorStore.getState().walkthrough;
            editorStore.getState().applyEdit(result);
            const after = editorStore.getState().walkthrough;
            return after && after !== before ? after : null;
          }}
          onHistory={(step) => {
            editorStore.getState()[step]();
            return editorStore.getState().walkthrough;
          }}
          onClose={(selection, lastShown) => {
            setRequest(null);
            editorStore.getState().closePreview();
            const state = editorStore.getState();
            // Skip if something else replaced the book or the walkthrough
            // Preview last showed (its own edits count).
            if (
              !selection ||
              !shouldRestoreSelection(selection, shown.book, state, lastShown)
            )
              return;
            state.selectView(selection.view);
            editorStore.getState().selectCell(selection.cell);
          }}
          onError={(message) => editorStore.getState().showError(message)}
        />
      )}
    </>
  );
}
