import { LayoutGrid, Save } from "lucide-react";
import { editorStore, useEditor } from "../state/app-store.js";
import { focusCanvas } from "./canvas-focus.js";
import { EditorMenu } from "./EditorMenu.js";
import { FullscreenButton } from "./FullscreenButton.js";
import { HistoryButtons } from "./HistoryButtons.js";
import { IconButton } from "./IconButton.js";
import { PanelToggle } from "./PanelToggle.js";
import { usePolygonDraft } from "./polygon-draft-state.js";
import { PolygonButtons } from "./PolygonButtons.js";
import { PreviewButton } from "./PreviewButton.js";
import { shortcutKeys } from "./shortcuts.js";
import { runShortcut } from "./use-shortcuts.js";
import { ViewField } from "./ViewField.js";

export function BookHeader() {
  const book = useEditor((s) => s.book);
  const fileName = useEditor((s) => s.fileName);
  const walkthrough = useEditor((s) => s.walkthrough);
  const selectedView = useEditor((s) => s.selectedView);
  const saving = useEditor((s) => s.saving);
  const save = useEditor((s) => s.save);
  const loading = useEditor((s) => s.status === "loading");
  const polygonDraft = usePolygonDraft();
  if (!book || !walkthrough) return null;

  return (
    <header className="book-header">
      <EditorMenu />
      <PanelToggle panel="pages" />
      {/* Seen in the Book tab and the browser tab's title instead. */}
      <h1 className="visually-hidden">{fileName}</h1>
      <ViewField
        selected={selectedView}
        count={walkthrough.views.length}
        disabled={loading}
        onPrevious={() => runShortcut("view-previous")}
        onNext={() => runShortcut("view-next")}
        onGo={(index) => editorStore.getState().selectView(index)}
        onLeave={focusCanvas}
      />
      <IconButton
        className="button button-icon page-grid-button"
        label="Find a page"
        icon={LayoutGrid}
        keys={shortcutKeys("page-grid")}
        aria-haspopup="dialog"
        unavailable={loading || walkthrough.views.length === 0}
        onClick={() => runShortcut("page-grid")}
      />
      {polygonDraft && (
        <PolygonButtons
          draft={polygonDraft}
          unavailable={loading}
          onReturnFocus={focusCanvas}
        />
      )}
      <HistoryButtons />
      <FullscreenButton className="button button-icon fullscreen-button" />
      <PreviewButton />
      <button
        type="button"
        className="button button-labelled button-primary"
        disabled={saving}
        onClick={() => void save()}
      >
        <Save className="icon" aria-hidden="true" />
        {saving ? "Saving…" : "Save"}
      </button>
      <PanelToggle panel="side" />
    </header>
  );
}
