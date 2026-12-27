import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type { LoadedBook } from "../book/load-book.js";
import { editorStore, useEditor } from "../state/app-store.js";
import {
  applyPlan,
  rememberLeadingSingles,
  type ViewEditPlan,
} from "../state/view-actions.js";
import { STALE_MESSAGE } from "../state/view-text.js";
import { AutoPairDialog } from "./AutoPairDialog.js";
import { ConfirmEditDialog } from "./ConfirmEditDialog.js";
import { focusPanelToggle } from "./panel-ids.js";

type DialogState = { book: LoadedBook; opener: HTMLElement } & (
  { kind: "confirm"; plan: ViewEditPlan } | { kind: "autopair" }
);

interface ViewEdits {
  /** Applies at once, or asks first if the edit would remove cells or lose settings. */
  request(plan: ViewEditPlan | null, opener: HTMLElement): void;
  openAutoPair(opener: HTMLElement): void;
  /** The open dialog, if any. Shown from the body, so hiding the panel can't hide it. */
  dialog: ReactNode;
}

/**
 * Edits to the layout of the views, with the dialogs that ask first. Focus
 * goes back to the button that was used, or to the first button in the
 * container if that one is gone. If the side panel was hidden meanwhile, it
 * goes to the panel's toggle.
 */
export function useViewEdits(
  container: RefObject<HTMLElement | null>,
): ViewEdits {
  const book = useEditor((s) => s.book);
  const walkthrough = useEditor((s) => s.walkthrough);
  const selected = useEditor((s) => s.selectedView);
  const [state, setState] = useState<DialogState | null>(null);

  // Opening another book (even one that is still loading) closes any dialog.
  useEffect(
    () =>
      editorStore.subscribe((next, previous) => {
        const loadingStarted =
          next.status === "loading" && previous.status !== "loading";
        if (loadingStarted || next.book !== previous.book) setState(null);
      }),
    [],
  );

  const restoreFocus = useCallback(
    (opener: HTMLElement) => {
      requestAnimationFrame(() => {
        // Another tab can hide the panel while the dialog is open.
        if (container.current?.closest("[hidden]")) {
          focusPanelToggle("side");
          return;
        }
        const target = opener.isConnected
          ? opener
          : container.current?.querySelector<HTMLElement>(
              "button:not(:disabled)",
            );
        target?.focus();
      });
    },
    [container],
  );

  function finish(plan: ViewEditPlan, opener: HTMLElement) {
    const outcome = applyPlan(editorStore, plan);
    if (outcome === "stale") editorStore.getState().showError(STALE_MESSAGE);
    setState(null);
    restoreFocus(opener);
    return outcome;
  }

  function cancel(opener: HTMLElement) {
    setState(null);
    restoreFocus(opener);
  }

  function request(plan: ViewEditPlan | null, opener: HTMLElement) {
    if (!plan || !book) return;
    if (plan.result.removedCells > 0 || plan.result.droppedSettings > 0) {
      setState({ kind: "confirm", plan, book, opener });
    } else {
      finish(plan, opener);
    }
  }

  function openAutoPair(opener: HTMLElement) {
    if (book) setState({ kind: "autopair", book, opener });
  }

  let dialog: ReactNode = null;
  if (state && book && walkthrough && state.book === book) {
    const { opener } = state;
    dialog =
      state.kind === "confirm" ? (
        <ConfirmEditDialog
          plan={state.plan}
          onCancel={() => cancel(opener)}
          onConfirm={() => finish(state.plan, opener)}
        />
      ) : (
        <AutoPairDialog
          book={book}
          walkthrough={walkthrough}
          selected={selected}
          onCancel={() => cancel(opener)}
          onApply={(plan, value) => {
            if (finish(plan, opener) === "applied") {
              rememberLeadingSingles(book, value);
            }
          }}
        />
      );
  }

  return {
    request,
    openAutoPair,
    dialog: dialog && createPortal(dialog, document.body),
  };
}
