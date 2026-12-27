import { Save } from "lucide-react";
import { usePreferences } from "../state/app-preferences.js";
import { useEditor } from "../state/app-store.js";
import { focusCanvas } from "./canvas-focus.js";
import { EditorMenu } from "./EditorMenu.js";
import { HistoryButtons } from "./HistoryButtons.js";
import { PanelToggle } from "./PanelToggle.js";
import { usePolygonDraft } from "./polygon-draft-state.js";
import { PolygonButtons } from "./PolygonButtons.js";
import { PreviewButton } from "./PreviewButton.js";
import { runShortcut } from "./use-shortcuts.js";
import { ViewStepper } from "./ViewStepper.js";

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export function BookHeader() {
  const book = useEditor((s) => s.book);
  const fileName = useEditor((s) => s.fileName);
  const walkthrough = useEditor((s) => s.walkthrough);
  const selectedView = useEditor((s) => s.selectedView);
  const pagesOpen = usePreferences((s) => s.panels.pages);
  const saving = useEditor((s) => s.saving);
  const save = useEditor((s) => s.save);
  const loading = useEditor((s) => s.status === "loading");
  const polygonDraft = usePolygonDraft();
  if (!book || !walkthrough) return null;

  const facts = [
    count(book.pages.length, "page", "pages"),
    count(walkthrough.views.length, "view", "views"),
    book.walkthroughSource === "archive"
      ? "walkthrough found"
      : "no walkthrough found, started a new one",
  ].join(" · ");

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
      <h1 title={fileName ?? undefined}>{fileName}</h1>
      <p className="book-facts" title={facts}>
        {facts}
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
