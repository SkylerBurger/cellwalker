import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LoadedBook } from "../book/load-book.js";
import type { Notice } from "../state/editor-store.js";
import { Toast } from "./Toast.js";

const EMPTY = '<div class="toast-area" role="status"></div>';

const render = (
  walkthroughSource?: LoadedBook["walkthroughSource"],
  toast: Notice | null = null,
) =>
  renderToStaticMarkup(
    <Toast
      book={walkthroughSource ? ({ walkthroughSource } as LoadedBook) : null}
      toast={toast}
      onToastDone={() => {}}
    />,
  );

describe("Toast", () => {
  it("keeps an empty status element while no book is open", () => {
    expect(render()).toBe(EMPTY);
  });

  it("says whether a walkthrough was found", () => {
    expect(render("archive")).toContain(">Walkthrough found<");
    expect(render("new")).toContain(
      ">No walkthrough found, started a new one<",
    );
  });

  it("shows a message from the store in place of the book's", () => {
    const html = render("archive", { id: 1, text: "Not now" });
    expect(html).toContain(">Not now<");
    expect(html).not.toContain("Walkthrough found");
  });

  it("leaves an unusable walkthrough to its banner", () => {
    expect(render("replaced")).toBe(EMPTY);
  });
});
