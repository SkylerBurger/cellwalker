import { FilePen } from "lucide-react";
import { useId } from "react";
import { editorStore, useEditor } from "../state/app-store.js";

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
        <p id={noteId} className="page-tools-note">
          These change the comic’s own pages when you save. Drag a grip to move
          a page.
        </p>
      )}
    </div>
  );
}
