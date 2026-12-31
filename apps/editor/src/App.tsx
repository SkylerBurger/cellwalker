import { useEffect } from "react";
import { pickBookFile } from "./book/pick-file.js";
import { NO_BOOK_FILE_MESSAGE } from "./book/messages.js";
import { editorStore, requestOpen, useEditor } from "./state/app-store.js";
import { Banners } from "./ui/Banners.js";
import { documentTitle } from "./ui/book-details.js";
import { BookThumbnails } from "./ui/BookThumbnails.js";
import { STAGE_ID } from "./ui/bar-size.js";
import { ButtonBar } from "./ui/ButtonBar.js";
import { EmptyState } from "./ui/EmptyState.js";
import { PageGridDialog } from "./ui/PageGridDialog.js";
import { ShortcutHelpDialog } from "./ui/ShortcutHelpDialog.js";
import { SidePanel } from "./ui/SidePanel.js";
import { Toast } from "./ui/Toast.js";
import { ThumbnailStrip } from "./ui/ThumbnailStrip.js";
import { WorkspaceCanvas } from "./ui/WorkspaceCanvas.js";
import { useFileDrop } from "./ui/use-file-drop.js";
import { useShortcuts, useSingleEscape } from "./ui/use-shortcuts.js";

function openDropped(files: File[]) {
  const file = pickBookFile(files);
  if (file) requestOpen(file);
  else editorStore.getState().showError(NO_BOOK_FILE_MESSAGE);
}

export function App() {
  const status = useEditor((s) => s.status);
  const book = useEditor((s) => s.book);
  const toast = useEditor((s) => s.toast);
  const dismissToast = useEditor((s) => s.dismissToast);
  const fileName = useEditor((s) => s.fileName);
  const dragging = useFileDrop(openDropped);
  useShortcuts();
  useSingleEscape();

  useEffect(() => {
    document.title = documentTitle(fileName);
  }, [fileName]);

  return (
    <div className="app">
      <Banners />
      {book ? (
        <div className="editor">
          {/* Outside main, which is inert while loading. */}
          <ButtonBar />
          <main className="workspace" inert={status === "loading"}>
            <BookThumbnails cbz={book.cbz}>
              <ThumbnailStrip />
              <PageGridDialog />
            </BookThumbnails>
            <div id={STAGE_ID} className="stage">
              <WorkspaceCanvas />
            </div>
            <SidePanel />
          </main>
        </div>
      ) : (
        status !== "loading" && <EmptyState />
      )}
      {status === "loading" && (
        <div className="loading" role="status">
          Opening book…
        </div>
      )}
      <Toast
        book={status === "ready" ? book : null}
        toast={toast}
        onToastDone={dismissToast}
      />
      <ShortcutHelpDialog />
      {dragging && (
        <div className="drop-highlight" aria-hidden="true">
          Drop a CBZ to open it
        </div>
      )}
    </div>
  );
}
