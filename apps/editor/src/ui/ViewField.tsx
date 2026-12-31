import { ChevronDown, ChevronUp } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";
import { viewIndexOf, viewRangeError } from "./book-details.js";
import { IconButton } from "./IconButton.js";
import { shortcutKeys } from "./shortcuts.js";
import { useTooltip } from "./use-tooltip.js";
import { VIEW_FIELD_ID } from "./view-field-focus.js";

interface ViewFieldProps {
  /** The selected view, counted from 0. */
  selected: number;
  /** How many views the walkthrough has. */
  count: number;
  disabled?: boolean;
  onPrevious(): void;
  onNext(): void;
  /** Goes to a view, counted from 0. */
  onGo(viewIndex: number): void;
  /** Called when the user is done typing, to move focus to the canvas. */
  onLeave(): void;
}

/**
 * "View 7 of 130" between two arrows, where the number can be typed over to go
 * to a view. The arrows point up and down, like the panel's list, so they suit
 * books read in either direction.
 */
export function ViewField({
  selected,
  count,
  disabled = false,
  onPrevious,
  onNext,
  onGo,
  onLeave,
}: ViewFieldProps) {
  return (
    <div className="view-field" role="group" aria-label="Change view">
      <IconButton
        label="Previous view"
        icon={ChevronUp}
        keys={shortcutKeys("view-previous")}
        unavailable={disabled || selected <= 0}
        onClick={onPrevious}
      />
      {count === 0 ? (
        <span>No views</span>
      ) : (
        <NumberField {...{ selected, count, disabled, onGo, onLeave }} />
      )}
      <IconButton
        label="Next view"
        icon={ChevronDown}
        keys={shortcutKeys("view-next")}
        unavailable={disabled || selected >= count - 1}
        onClick={onNext}
      />
    </div>
  );
}

/**
 * Tells screen readers which view is selected, as an input's new value is not
 * announced. It is apart from the field, so that it also speaks while the field
 * is not shown.
 */
export function ViewStatus({
  selected,
  count,
}: Pick<ViewFieldProps, "selected" | "count">) {
  return (
    <span role="status" className="visually-hidden">
      {count === 0 ? "No views" : `View ${selected + 1} of ${count}`}
    </span>
  );
}

function NumberField({
  selected,
  count,
  disabled,
  onGo,
  onLeave,
}: Pick<
  ViewFieldProps,
  "selected" | "count" | "disabled" | "onGo" | "onLeave"
>) {
  const errorId = useId();
  const { bubbleRef, triggerProps } = useTooltip();
  // What the user is typing while the field has focus; null shows the view.
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setDraft(null);
    setError(null);
  }

  function leave(input: HTMLInputElement) {
    reset();
    input.blur();
    onLeave();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    if (event.key === "Escape") {
      event.preventDefault();
      return leave(input);
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (draft === null) return leave(input);
    const viewIndex = viewIndexOf(draft, count);
    if (viewIndex === null) {
      setError(viewRangeError(count));
      input.select();
      return;
    }
    if (viewIndex !== selected) onGo(viewIndex);
    leave(input);
  }

  return (
    <div className="view-field-number">
      <label htmlFor={VIEW_FIELD_ID}>
        <span className="visually-hidden">Go to view</span>
        <span aria-hidden="true">View</span>
      </label>
      <input
        id={VIEW_FIELD_ID}
        type="text"
        // No numeric inputMode: the iPhone's number pad has no Return key.
        enterKeyHint="go"
        autoComplete="off"
        // Room for the highest number, so the bar does not shift.
        style={{ width: `${String(count).length + 2}ch` }}
        value={draft ?? String(selected + 1)}
        disabled={disabled}
        aria-keyshortcuts="G"
        aria-invalid={error !== null}
        aria-describedby={error !== null ? errorId : undefined}
        {...triggerProps}
        // The tooltip shows on hover only: on focus it would cover the error.
        onFocus={(event) => event.currentTarget.select()}
        onMouseDown={(event) => {
          // The first click would put a caret in the text and deselect it.
          if (document.activeElement === event.currentTarget) return;
          event.preventDefault();
          event.currentTarget.focus();
        }}
        onChange={(event) => {
          setDraft(event.currentTarget.value);
          setError(null);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          triggerProps.onBlur();
          reset();
        }}
      />
      <span>of {count}</span>
      {error !== null && (
        <span id={errorId} className="view-field-error" role="alert">
          {error}
        </span>
      )}
      <span ref={bubbleRef} popover="manual" role="tooltip" className="tooltip">
        Go to view
        <kbd>{shortcutKeys("go-to-view")}</kbd>
      </span>
    </div>
  );
}
