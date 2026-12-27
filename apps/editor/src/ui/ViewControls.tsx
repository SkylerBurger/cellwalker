import { useRef } from "react";
import type { ReadingDirection } from "@cellwalker/format";
import { useEditor } from "../state/app-store.js";
import { planDirection } from "../state/view-actions.js";
import { DIRECTION_LABELS } from "../state/view-text.js";
import { useViewEdits } from "./use-view-edits.js";

const DIRECTIONS: ReadingDirection[] = ["ltr", "rtl"];

export function ViewControls() {
  const walkthrough = useEditor((s) => s.walkthrough);
  const selected = useEditor((s) => s.selectedView);
  const barRef = useRef<HTMLDivElement>(null);
  const { request, openAutoPair, dialog } = useViewEdits(barRef);

  if (!walkthrough || walkthrough.views.length === 0) return null;
  const direction = walkthrough.readingDirection ?? "ltr";

  return (
    <>
      <div
        ref={barRef}
        className="view-controls"
        role="toolbar"
        aria-label="Whole book"
      >
        <div
          className="direction"
          role="group"
          aria-label="Reading direction, for the whole book"
        >
          <span className="direction-label" aria-hidden="true">
            Reading direction
          </span>
          {DIRECTIONS.map((value) => (
            <button
              key={value}
              type="button"
              className={`button${direction === value ? " button-selected" : ""}`}
              aria-pressed={direction === value}
              onClick={(e) =>
                request(
                  planDirection(walkthrough, selected, value),
                  e.currentTarget,
                )
              }
            >
              {DIRECTION_LABELS[value]}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="button"
          aria-haspopup="dialog"
          onClick={(e) => openAutoPair(e.currentTarget)}
        >
          Auto-pair…
        </button>
      </div>
      {dialog}
    </>
  );
}
