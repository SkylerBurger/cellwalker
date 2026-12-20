import { useEditor } from "../state/app-store.js";
import { OpenButton } from "./OpenButton.js";

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export function BookHeader() {
  const book = useEditor((s) => s.book);
  const walkthrough = useEditor((s) => s.walkthrough);
  if (!book || !walkthrough) return null;

  return (
    <header className="book-header">
      <h1 title={book.fileName}>{book.fileName}</h1>
      <p className="book-facts">
        {count(book.pages.length, "page", "pages")} ·{" "}
        {count(walkthrough.views.length, "view", "views")} ·{" "}
        {book.walkthroughSource === "archive"
          ? "walkthrough found"
          : "no walkthrough found, started a new one"}
      </p>
      <OpenButton />
    </header>
  );
}
