import type { ReadingDirection } from "@panelwalker/format";
import { LayoutArrowRight, WandSparkles } from "lucide-react";
import { useId, useRef } from "react";
import { useEditor } from "../state/app-store.js";
import { pageOrderOf } from "../state/editor-store.js";
import { planDirection } from "../state/view-actions.js";
import { DIRECTION_LABELS } from "../state/view-text.js";
import { pageCount, viewCount } from "./book-details.js";
import { BookSettings } from "./BookSettings.js";
import { useViewEdits } from "./use-view-edits.js";

const DIRECTIONS: ReadingDirection[] = ["ltr", "rtl"];

/** What applies to the whole book: its details, reading direction, defaults and Auto-pair. */
export function BookTab() {
  const book = useEditor((s) => s.book);
  const fileName = useEditor((s) => s.fileName);
  const pageOrder = useEditor((s) => s.pageOrder);
  const walkthrough = useEditor((s) => s.walkthrough);
  const selected = useEditor((s) => s.selectedView);
  const container = useRef<HTMLDivElement>(null);
  const directionId = useId();
  const { request, openAutoPair, dialog } = useViewEdits(container);

  if (!book || !walkthrough) return null;
  const direction = walkthrough.readingDirection ?? "ltr";

  return (
    <>
      <div ref={container} className="panel-body">
        <div className="book-details">
          <p className="book-name">{fileName}</p>
          <p>
            {pageCount(pageOrderOf({ book, pageOrder }).length)} ·{" "}
            {viewCount(walkthrough.views.length)}
          </p>
        </div>

        <div className="direction" role="group" aria-labelledby={directionId}>
          <span id={directionId}>Reading direction</span>
          {DIRECTIONS.map((value) => (
            <button
              key={value}
              type="button"
              className={`button button-labelled${direction === value ? " button-selected" : ""}`}
              aria-pressed={direction === value}
              onClick={(e) =>
                request(
                  planDirection(walkthrough, selected, value),
                  e.currentTarget,
                )
              }
            >
              {/* Lucide has no left-pointing version of this icon. */}
              <LayoutArrowRight
                className={`icon${value === "rtl" ? " icon-mirrored" : ""}`}
                aria-hidden="true"
              />
              {DIRECTION_LABELS[value]}
            </button>
          ))}
        </div>

        <BookSettings />

        {walkthrough.views.length > 0 && (
          <button
            type="button"
            className="button button-labelled"
            aria-haspopup="dialog"
            onClick={(e) => openAutoPair(e.currentTarget)}
          >
            <WandSparkles className="icon" aria-hidden="true" />
            Auto-pair…
          </button>
        )}
      </div>
      {dialog}
    </>
  );
}
