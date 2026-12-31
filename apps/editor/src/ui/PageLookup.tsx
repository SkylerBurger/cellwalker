import { useId, useRef, useState, type FormEvent } from "react";
import type { PageJump } from "../model/index.js";
import { pageJumpError } from "./book-details.js";
import { swallowSecondClick } from "./second-click.js";

interface PageLookupProps {
  /** How many pages the book has. */
  count: number;
  /**
   * Goes to the view with the typed page if it can, which closes the dialog,
   * and says how that went.
   */
  onLookup(text: string): PageJump;
}

/** Finds a page by its number. The rest of the editor's navigation counts views. */
export function PageLookup({ count, onLookup }: PageLookupProps) {
  const id = useId();
  const errorId = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** Where Go was clicked, or null if a key submitted the form. */
  const clicked = useRef<{ clientX: number; clientY: number } | null>(null);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const jump = onLookup(text);
    if (jump.kind === "view" && clicked.current) {
      swallowSecondClick(clicked.current);
    }
    clicked.current = null;
    setError(pageJumpError(jump, count));
    event.currentTarget.querySelector("input")?.select();
  }

  return (
    <form className="page-lookup" onSubmit={onSubmit}>
      <label htmlFor={id}>Page number</label>
      <input
        id={id}
        type="text"
        // No numeric inputMode: the iPhone's number pad has no Return key.
        enterKeyHint="go"
        autoComplete="off"
        value={text}
        aria-invalid={error !== null}
        aria-describedby={error !== null ? errorId : undefined}
        onChange={(event) => {
          setText(event.currentTarget.value);
          setError(null);
        }}
      />
      <span>of {count}</span>
      <button
        type="submit"
        className="button"
        onClick={({ detail, clientX, clientY }) => {
          // Enter in the field clicks the button too, with a detail of zero.
          clicked.current = detail > 0 ? { clientX, clientY } : null;
        }}
      >
        Go
      </button>
      {error !== null && (
        <span id={errorId} className="page-lookup-error" role="alert">
          {error}
        </span>
      )}
    </form>
  );
}
