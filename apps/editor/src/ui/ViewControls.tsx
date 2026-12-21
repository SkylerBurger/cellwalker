import { useCallback, useEffect, useRef, useState } from "react";
import type { ReadingDirection } from "@cellwalker/format";
import type { LoadedBook } from "../book/load-book.js";
import { editorStore, useEditor } from "../state/app-store.js";
import {
  applyPlan,
  pairAvailability,
  planDirection,
  planPair,
  planSplit,
  primaryAction,
  rememberLeadingSingles,
  type ViewEditPlan,
} from "../state/view-actions.js";
import { DIRECTION_LABELS, STALE_MESSAGE } from "../state/view-text.js";
import { layoutKind } from "../model/index.js";
import { ViewSettings } from "./ViewSettings.js";
import { LayoutChip } from "./LayoutChip.js";
import { AutoPairDialog } from "./AutoPairDialog.js";
import { ConfirmEditDialog } from "./ConfirmEditDialog.js";

type DialogState = { book: LoadedBook; opener: HTMLElement | null } & (
  { kind: "confirm"; plan: ViewEditPlan } | { kind: "autopair" }
);

const DIRECTIONS: ReadingDirection[] = ["ltr", "rtl"];

export function ViewControls() {
  const book = useEditor((s) => s.book);
  const walkthrough = useEditor((s) => s.walkthrough);
  const selected = useEditor((s) => s.selectedView);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  // Opening another book (even one that is still loading) closes any dialog.
  useEffect(
    () =>
      editorStore.subscribe((state, previous) => {
        const loadingStarted =
          state.status === "loading" && previous.status !== "loading";
        if (loadingStarted || state.book !== previous.book) setDialog(null);
      }),
    [],
  );

  /** Puts focus back after an edit or a dialog, even if the opener is gone. */
  const restoreFocus = useCallback((opener: HTMLElement | null) => {
    requestAnimationFrame(() => {
      const usable =
        opener?.isConnected === true &&
        !(opener instanceof HTMLButtonElement && opener.disabled);
      const target = usable
        ? opener
        : barRef.current?.querySelector<HTMLElement>("button:not(:disabled)");
      target?.focus();
    });
  }, []);

  const finish = useCallback(
    (plan: ViewEditPlan, opener: HTMLElement | null) => {
      const outcome = applyPlan(editorStore, plan);
      if (outcome === "stale") {
        editorStore.getState().showError(STALE_MESSAGE);
      }
      setDialog(null);
      restoreFocus(opener);
      return outcome;
    },
    [restoreFocus],
  );

  if (!book || !walkthrough || walkthrough.views.length === 0) return null;

  const view = walkthrough.views[selected];
  const direction = walkthrough.readingDirection ?? "ltr";
  const action = primaryAction(walkthrough, selected);
  const availability =
    action === "pair" ? pairAvailability(walkthrough, selected) : null;
  const reason = availability && !availability.ok ? availability.reason : null;
  const reasonId = "view-controls-reason";

  /** Applies at once, or asks first if the edit would remove cells or lose settings. */
  function request(plan: ViewEditPlan | null, opener: HTMLElement) {
    if (!plan) return;
    if (plan.result.removedCells > 0 || plan.result.droppedSettings > 0) {
      setDialog({ kind: "confirm", plan, book: book!, opener });
    } else {
      finish(plan, opener);
    }
  }

  const visible = dialog?.book === book ? dialog : null;

  return (
    <>
      <div
        ref={barRef}
        className="view-controls"
        role="toolbar"
        aria-label="Selected view"
      >
        {view && (
          <span className="current-view">
            View {selected + 1}{" "}
            <LayoutChip kind={layoutKind(walkthrough, view)} />
          </span>
        )}
        {action === "split" ? (
          <button
            key="split"
            type="button"
            className="button"
            onClick={(e) =>
              request(planSplit(walkthrough, selected), e.currentTarget)
            }
          >
            Split spread
          </button>
        ) : (
          <button
            key="pair"
            type="button"
            className="button"
            disabled={reason !== null}
            aria-describedby={reason !== null ? reasonId : undefined}
            onClick={(e) =>
              request(planPair(walkthrough, selected), e.currentTarget)
            }
          >
            Pair with next page
          </button>
        )}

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
          onClick={(e) =>
            setDialog({ kind: "autopair", book, opener: e.currentTarget })
          }
        >
          Auto-pair…
        </button>

        <ViewSettings index={selected} />

        {reason !== null && (
          <p id={reasonId} className="controls-reason">
            {reason}
          </p>
        )}
      </div>

      {visible?.kind === "confirm" && (
        <ConfirmEditDialog
          plan={visible.plan}
          onCancel={() => {
            setDialog(null);
            restoreFocus(visible.opener);
          }}
          onConfirm={() => finish(visible.plan, visible.opener)}
        />
      )}
      {visible?.kind === "autopair" && (
        <AutoPairDialog
          book={book}
          walkthrough={walkthrough}
          selected={selected}
          onCancel={() => {
            setDialog(null);
            restoreFocus(visible.opener);
          }}
          onApply={(plan, value) => {
            if (finish(plan, visible.opener) === "applied") {
              rememberLeadingSingles(book, value);
            }
          }}
        />
      )}
    </>
  );
}
