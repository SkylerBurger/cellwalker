import { useEffect, useState } from "react";
import type { LoadedBook } from "../book/load-book.js";
import { openedMessage } from "../book/messages.js";

const TOAST_MS = 5000;

/**
 * Says briefly whether the book just opened came with a walkthrough. The
 * status element is always there, even with no book: screen readers announce
 * text added to one, but often miss one that arrives with its text.
 */
export function Toast({ book }: { book: LoadedBook | null }) {
  // The book whose message has had its time. Saving and importing keep the
  // same book object, so they don't bring the message back.
  const [finished, setFinished] = useState<LoadedBook | null>(null);
  useEffect(() => {
    if (!book) return;
    const timer = setTimeout(() => setFinished(book), TOAST_MS);
    return () => clearTimeout(timer);
  }, [book]);

  const message =
    book && book !== finished ? openedMessage(book.walkthroughSource) : null;
  return (
    <div className="toast-area" role="status">
      {message && <p className="toast">{message}</p>}
    </div>
  );
}
