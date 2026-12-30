import { Minus, Plus } from "lucide-react";
import { useId, useMemo, useState, type FormEvent } from "react";
import type { LoadedBook } from "../book/load-book.js";
import {
  pageSlotCount,
  parseLeadingSingles,
  planAutoPair,
  rememberedLeadingSingles,
  stepCount,
  type ViewEditPlan,
} from "../state/view-actions.js";
import {
  AUTOPAIR_HELP,
  AUTOPAIR_NO_CHANGE,
  autoPairApplyLabel,
  autoPairRemovalNote,
  describeLayout,
} from "../state/view-text.js";
import type { Walkthrough } from "@panelwalker/format";
import { useEditor } from "../state/app-store.js";
import { pageOrderOf } from "../state/editor-store.js";
import { IconButton } from "./IconButton.js";
import { Modal } from "./Modal.js";

export function AutoPairDialog({
  book,
  walkthrough,
  selected,
  onApply,
  onCancel,
}: {
  book: LoadedBook;
  walkthrough: Walkthrough;
  selected: number;
  onApply(plan: ViewEditPlan, leadingSingles: number): void;
  onCancel(): void;
}) {
  const max = pageSlotCount(walkthrough);
  const [text, setText] = useState(() =>
    String(Math.min(rememberedLeadingSingles(book), max)),
  );
  const fieldId = useId();
  const helpId = useId();
  const errorId = useId();

  const parsed = useMemo(() => parseLeadingSingles(text, max), [text, max]);
  const planned = useMemo(
    () =>
      parsed.ok ? planAutoPair(walkthrough, selected, parsed.value) : null,
    [walkthrough, selected, parsed],
  );
  const pageOrder = useEditor((s) => s.pageOrder);
  const pages = useMemo(
    () => pageOrderOf({ book, pageOrder }),
    [book, pageOrder],
  );
  const layout = useMemo(
    () =>
      planned?.ok
        ? describeLayout(planned.plan.result.walkthrough, pages)
        : null,
    [planned, pages],
  );

  const plan = planned?.ok ? planned.plan : null;
  const removed = plan?.result.removedCells ?? 0;
  const dropped = plan?.result.droppedSettings ?? 0;
  const loses = removed > 0 || dropped > 0;
  const changes = plan !== null && plan.result.walkthrough !== walkthrough;
  const canApply = plan !== null && changes;

  const step = (delta: 1 | -1) => {
    const base = parsed.ok ? parsed.value : Math.min(1, max);
    setText(String(stepCount(base, delta, max)));
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    if (plan && canApply && parsed.ok) onApply(plan, parsed.value);
  }

  return (
    <Modal title="Auto-pair pages" onCancel={onCancel}>
      <form onSubmit={submit} noValidate>
        <label htmlFor={fieldId} className="modal-label">
          Single pages before the first pair
        </label>
        <div className="stepper">
          <IconButton
            label="One fewer single page"
            icon={Minus}
            unavailable={parsed.ok && parsed.value <= 0}
            onClick={() => step(-1)}
          />
          <input
            id={fieldId}
            data-autofocus
            type="number"
            inputMode="numeric"
            min={0}
            max={max}
            step={1}
            value={text}
            aria-invalid={!parsed.ok}
            aria-describedby={`${helpId}${parsed.ok ? "" : ` ${errorId}`}`}
            onChange={(event) => setText(event.target.value)}
          />
          <IconButton
            label="One more single page"
            icon={Plus}
            unavailable={parsed.ok && parsed.value >= max}
            onClick={() => step(1)}
          />
        </div>
        <p id={helpId} className="modal-help">
          {AUTOPAIR_HELP}
        </p>
        {!parsed.ok && (
          <p id={errorId} className="modal-error" role="alert">
            {parsed.message}
          </p>
        )}

        <div className="preview" aria-live="polite">
          {layout && (
            <>
              <p className="preview-label">Layout</p>
              <p className="preview-text">
                {layout.text === "" ? "No views." : layout.text}
              </p>
              {layout.notes.map((note) => (
                <p key={note} className="modal-help">
                  {note}
                </p>
              ))}
            </>
          )}
          {planned && !planned.ok && (
            <p className="modal-error">{planned.message}</p>
          )}
        </div>
        {plan && !changes && <p role="status">{AUTOPAIR_NO_CHANGE}</p>}
        {plan && loses && (
          <p className="modal-warning" role="status">
            {autoPairRemovalNote(removed, dropped)}
          </p>
        )}

        <div className="modal-actions">
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="submit"
            className={`button ${loses ? "button-danger" : "button-primary"}`}
            disabled={!canApply}
          >
            {autoPairApplyLabel(removed, dropped)}
          </button>
        </div>
      </form>
    </Modal>
  );
}
