import { Columns2, SquareSplitHorizontal } from "lucide-react";
import { useId, useRef } from "react";
import { layoutKind } from "../model/index.js";
import { usePreferences } from "../state/app-preferences.js";
import { useEditor } from "../state/app-store.js";
import {
  pairAvailability,
  planPair,
  planSplit,
  primaryAction,
} from "../state/view-actions.js";
import { addPageHint } from "../state/view-text.js";
import { LayoutChip } from "./LayoutChip.js";
import { useViewEdits } from "./use-view-edits.js";
import { pageOrderOf } from "../state/editor-store.js";
import { ViewSettings } from "./ViewSettings.js";

/** The view's pages in reading order, with their file names. */
function ViewPages({ files }: { files: readonly string[] }) {
  const book = useEditor((s) => s.book);
  const pageOrder = useEditor((s) => s.pageOrder);
  const pages = pageOrderOf({ book, pageOrder });
  return (
    <ul className="view-pages" aria-label="Pages in this view">
      {files.map((file, i) => {
        const index = pages.indexOf(file);
        return (
          // A view can list the same page twice.
          <li key={`${i}:${file}`}>
            <span className="view-page-number">
              {index < 0 ? "Missing page" : `Page ${index + 1}`}
            </span>{" "}
            <span className="view-page-file">{file}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** The selected view: its pages, pair or split it, and override the book's settings. */
export function ViewTab() {
  const walkthrough = useEditor((s) => s.walkthrough);
  const selected = useEditor((s) => s.selectedView);
  const pagesOpen = usePreferences((s) => s.panels.pages);
  const editingPages = useEditor((s) => s.editingPages);
  const container = useRef<HTMLDivElement>(null);
  const reasonId = useId();
  const { request, dialog } = useViewEdits(container);

  const view = walkthrough?.views[selected];
  if (!walkthrough || !view) {
    return (
      <p className="panel-empty">
        No view selected. {addPageHint(pagesOpen, editingPages)} to make one.
      </p>
    );
  }

  const canSplit = primaryAction(walkthrough, selected) === "split";
  const availability = canSplit
    ? null
    : pairAvailability(walkthrough, selected);
  const reason = availability && !availability.ok ? availability.reason : null;

  return (
    <>
      <div ref={container} className="panel-body">
        <h2 className="current-view">
          View {selected + 1}{" "}
          <LayoutChip kind={layoutKind(walkthrough, view)} />
        </h2>
        <ViewPages files={view.pages} />
        {canSplit ? (
          <button
            key="split"
            type="button"
            className="button button-labelled"
            onClick={(e) =>
              request(planSplit(walkthrough, selected), e.currentTarget)
            }
          >
            <SquareSplitHorizontal className="icon" aria-hidden="true" />
            Split spread
          </button>
        ) : (
          <button
            key="pair"
            type="button"
            className="button button-labelled"
            // Not `disabled`, so it can take focus after a split.
            aria-disabled={reason !== null || undefined}
            aria-describedby={reason !== null ? reasonId : undefined}
            onClick={(e) => {
              if (reason !== null) return;
              request(planPair(walkthrough, selected), e.currentTarget);
            }}
          >
            <Columns2 className="icon" aria-hidden="true" />
            Pair with next page
          </button>
        )}
        {reason !== null && (
          <p id={reasonId} className="controls-reason">
            {reason}
          </p>
        )}
        <ViewSettings index={selected} />
      </div>
      {dialog}
    </>
  );
}
