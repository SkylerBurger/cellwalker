import { useState } from "react";
import { editorStore, useEditor } from "../state/app-store.js";
import { PreviewOverlay, type PreviewRequest } from "./PreviewOverlay.js";

/** Opens a preview of the working walkthrough, at the selected cell. */
export function PreviewButton() {
  const book = useEditor((s) => s.book);
  const walkthrough = useEditor((s) => s.walkthrough);
  const [request, setRequest] = useState<PreviewRequest | null>(null);

  const shown = request && request.book === book ? request : null;
  return (
    <>
      <button
        type="button"
        className="button"
        disabled={!book || !walkthrough || walkthrough.views.length === 0}
        aria-haspopup="dialog"
        onClick={() => {
          const state = editorStore.getState();
          if (!state.book || !state.walkthrough) return;
          setRequest({
            book: state.book,
            walkthrough: state.walkthrough,
            view: state.selectedView,
            cell: state.selectedCell,
          });
        }}
      >
        Preview
      </button>
      {shown && (
        <PreviewOverlay
          request={shown}
          onClose={(selection) => {
            setRequest(null);
            const state = editorStore.getState();
            // Skip if another book or walkthrough replaced the snapshot's.
            if (
              !selection ||
              state.book !== shown.book ||
              state.walkthrough !== shown.walkthrough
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
