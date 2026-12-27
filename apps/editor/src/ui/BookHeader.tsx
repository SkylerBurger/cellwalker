import { Save } from "lucide-react";
import { usePreferences } from "../state/app-preferences.js";
import { useEditor } from "../state/app-store.js";
import { pageOrderOf } from "../state/editor-store.js";
import { pageCount } from "./book-details.js";
import { focusCanvas } from "./canvas-focus.js";
import { EditorMenu } from "./EditorMenu.js";
import { HistoryButtons } from "./HistoryButtons.js";
import { PanelToggle } from "./PanelToggle.js";
import { usePolygonDraft } from "./polygon-draft-state.js";
import { PolygonButtons } from "./PolygonButtons.js";
import { PreviewButton } from "./PreviewButton.js";
import { runShortcut } from "./use-shortcuts.js";
import { ViewStepper } from "./ViewStepper.js";

export function BookHeader() {
  const book = useEditor((s) => s.book);
  const fileName = useEditor((s) => s.fileName);
  const pageOrder = useEditor((s) => s.pageOrder);
  const walkthrough = useEditor((s) => s.walkthrough);
  const selectedView = useEditor((s) => s.selectedView);
  const pagesOpen = usePreferences((s) => s.panels.pages);
  const saving = useEditor((s) => s.saving);
  const save = useEditor((s) => s.save);
  const loading = useEditor((s) => s.status === "loading");
  const polygonDraft = usePolygonDraft();
  if (!book || !walkthrough) return null;

  return (
    <header className="book-header">
      <EditorMenu />
      <PanelToggle panel="pages" />
      {!pagesOpen && (
        <ViewStepper
          selected={selectedView}
          count={walkthrough.views.length}
          onPrevious={() => runShortcut("view-previous")}
          onNext={() => runShortcut("view-next")}
        />
      )}
      {/* Seen in the Book tab and the browser tab's title instead. */}
      <h1 className="visually-hidden">{fileName}</h1>
      <p className="book-facts">
        {pageCount(pageOrderOf({ book, pageOrder }).length)}
      </p>
      {polygonDraft && (
        <PolygonButtons
          draft={polygonDraft}
          unavailable={loading}
          onReturnFocus={focusCanvas}
        />
      )}
      <HistoryButtons />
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
