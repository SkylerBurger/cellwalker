import { useId, useState, type KeyboardEvent } from "react";
import type { PageJump } from "../model/index.js";
import { pageJumpError } from "./book-details.js";
import { PAGE_FIELD_ID } from "./page-field-focus.js";
import { shortcutKeys } from "./shortcuts.js";
import { useTooltip } from "./use-tooltip.js";

interface PageFieldProps {
  /** The selected view's page numbers, e.g. "12–13". */
  current: string;
  /** How many pages the book has. */
  count: number;
  disabled?: boolean;
  /** Goes to the typed page if it can, and says how that went. */
  onJump(text: string): PageJump;
  /** Called when the user is done, to move focus to the canvas. */
  onLeave(): void;
}

/** "Page 12 of 240", where the number can be typed over to go to a page. */
export function PageField({
  current,
  count,
  disabled,
  onJump,
  onLeave,
}: PageFieldProps) {
  const errorId = useId();
  const { bubbleRef, triggerProps } = useTooltip();
  // What the user is typing while the field has focus; null shows the page.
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
    if (draft === null || draft === current) return leave(input);
    const message = pageJumpError(onJump(draft), count);
    if (message === null) return leave(input);
    setError(message);
    input.select();
  }

  return (
    <div className="page-field">
      <label htmlFor={PAGE_FIELD_ID}>
        <span className="visually-hidden">Go to page</span>
        <span className="page-field-label" aria-hidden="true">
          Page
        </span>
      </label>
      <input
        id={PAGE_FIELD_ID}
        type="text"
        // No numeric inputMode: the iPhone's number pad has no Return key.
        enterKeyHint="go"
        autoComplete="off"
        // Room for a spread's two numbers, so the header does not shift.
        style={{ width: `${2 * String(count).length + 2}ch` }}
        value={draft ?? current}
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
      <span className="page-field-count">of {count}</span>
      {error !== null && (
        <span id={errorId} className="page-field-error" role="alert">
          {error}
        </span>
      )}
      <span ref={bubbleRef} popover="manual" role="tooltip" className="tooltip">
        Go to page
        <kbd>{shortcutKeys("go-to-page")}</kbd>
      </span>
    </div>
  );
}
