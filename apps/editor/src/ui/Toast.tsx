import { useEffect, useState } from "react";
import type { LoadedBook } from "../book/load-book.js";
import { openedMessage } from "../book/messages.js";
import { startToastTimer } from "./toast-timer.js";

/**
 * Says briefly whether the book just opened came with a walkthrough. The
 * status element is always there, even with no book: screen readers announce
 * text added to one, but often miss one that arrives with its text.
 */
export function Toast({ book }: { book: LoadedBook | null }) {
  // The book whose message has had its time, or was cut short. Saving and
  // importing keep the same book object, so they don't bring it back.
  const [finished, setFinished] = useState<LoadedBook | null>(null);
  useEffect(() => {
    if (!book) return;
    return startToastTimer(() => setFinished(book));
  }, [book]);

  const message =
    book && book !== finished ? openedMessage(book.walkthroughSource) : null;
  return (
    <div className="toast-area" role="status">
      {message && <p className="toast">{message}</p>}
    </div>
  );
}
