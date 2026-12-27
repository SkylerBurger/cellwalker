import { FilePen, FilePlus } from "lucide-react";
import { useId, useState } from "react";
import { createPortal } from "react-dom";
import type { LoadedBook } from "../book/load-book.js";
import { editorStore, useEditor } from "../state/app-store.js";
import {
  blankPageSizeOptions,
  insertBlankPage,
  type BlankPageChoice,
} from "../state/blank-page-actions.js";
import { InsertPageDialog } from "./InsertPageDialog.js";
import { PANEL_IDS } from "./panel-ids.js";

/** Focuses a view in the strip, once it is shown there. */
function focusStripView(index: number) {
  requestAnimationFrame(() =>
    document
      .querySelector<HTMLElement>(
        `#${PANEL_IDS.pages} [data-view-index="${index}"] .strip-view`,
      )
      ?.focus(),
  );
}

/** Opens a dialog that inserts a blank page next to the selected view. */
function InsertPageButton() {
  const book = useEditor((s) => s.book);
  const loading = useEditor((s) => s.status === "loading");
  const selected = useEditor((s) => s.selectedView);
  const available = useEditor((s) => blankPageSizeOptions(s, "after") !== null);
  /** The book the dialog was opened for. Another book closes it. */
  const [asking, setAsking] = useState<LoadedBook | null>(null);
  const reasonId = useId();
  if (asking && (asking !== book || loading)) setAsking(null);

  function insert(choice: BlankPageChoice) {
    const index = insertBlankPage(editorStore, choice);
    setAsking(null);
    if (index !== null) focusStripView(index);
  }

  return (
    <>
      <button
        type="button"
        className="button button-labelled"
        aria-haspopup="dialog"
        aria-disabled={!available || undefined}
        aria-describedby={available ? undefined : reasonId}
        onClick={() => {
          if (available) setAsking(book);
        }}
      >
        <FilePlus className="icon" aria-hidden="true" />
        Insert blank page…
      </button>
      {!available && (
        <p id={reasonId} className="page-tools-note">
          Add a page as a view first. A blank page goes next to a view.
        </p>
      )}
      {asking &&
        createPortal(
          <InsertPageDialog
            viewNumber={selected + 1}
            sizesFor={(side) =>
              blankPageSizeOptions(editorStore.getState(), side)
            }
            onInsert={insert}
            onCancel={() => setAsking(null)}
          />,
          document.body,
        )}
    </>
  );
}

/**
 * The top of the pages panel: turns the controls that change the comic's own
 * pages on and off. Everything else in the editor only changes the walkthrough.
 */
export function PageTools() {
  const editing = useEditor((s) => s.editingPages);
  const noteId = useId();
  return (
    <div className="page-tools">
      <button
        type="button"
        className={`button button-labelled${editing ? " button-selected" : ""}`}
        aria-pressed={editing}
        aria-describedby={editing ? noteId : undefined}
        onClick={() => editorStore.getState().setEditingPages(!editing)}
      >
        <FilePen className="icon" aria-hidden="true" />
        Edit pages
      </button>
      {editing && (
        <>
          <p id={noteId} className="page-tools-note">
            These change the comic’s own pages when you save. Drag a grip to
            move a page, or use its trash button to delete it.
          </p>
          <InsertPageButton />
        </>
      )}
    </div>
  );
}
