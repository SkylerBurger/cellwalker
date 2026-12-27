import { Save } from "lucide-react";
import { useEditor } from "../state/app-store.js";
import { BookSettings } from "./BookSettings.js";
import { ImportJsonButton } from "./ImportJsonButton.js";
import { HelpButton, HistoryButtons } from "./HistoryButtons.js";
import { OpenButton } from "./OpenButton.js";
import { PreferencesButton } from "./PreferencesDialog.js";
import { PreviewButton } from "./PreviewButton.js";

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export function BookHeader() {
  const book = useEditor((s) => s.book);
  const walkthrough = useEditor((s) => s.walkthrough);
  const saving = useEditor((s) => s.saving);
  const save = useEditor((s) => s.save);
  const exportJson = useEditor((s) => s.exportJson);
  if (!book || !walkthrough) return null;

  return (
    <header className="book-header">
      <h1 title={book.fileName}>{book.fileName}</h1>
      <p className="book-facts">
        {count(book.pages.length, "page", "pages")} ·{" "}
        {count(walkthrough.views.length, "view", "views")} ·{" "}
        {book.walkthroughSource === "archive"
          ? "walkthrough found"
          : "no walkthrough found, started a new one"}
      </p>
      <button
        type="button"
        className="button button-labelled button-primary"
        disabled={saving}
        onClick={() => void save()}
      >
        <Save className="icon" aria-hidden="true" />
        {saving ? "Saving…" : "Save"}
      </button>
      <HistoryButtons />
      <PreviewButton />
      <BookSettings />
      <OpenButton />
      <ImportJsonButton />
      <button type="button" className="button" onClick={exportJson}>
        Export JSON
      </button>
      <PreferencesButton />
      <HelpButton />
    </header>
  );
}
