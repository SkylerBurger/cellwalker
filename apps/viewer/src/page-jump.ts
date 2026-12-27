// The "Go to page" dialog. Its markup is in index.html, which keeps it out of
// the bundle.
import type { Reader } from "@cellwalker/player";

type PageReader = Pick<Reader, "pageCount" | "pageIndex" | "goToPage">;

/**
 * Goes to the page typed (counted from 1) in either mode. Returns what to tell
 * the user if it cannot; the reader has not moved then.
 */
export function jumpToPage(text: string, reader: PageReader): string | null {
  const digits = text.trim();
  const page = /^[0-9]+$/.test(digits) ? Number(digits) : 0;
  if (page < 1 || page > reader.pageCount) {
    return `Enter a page from 1 to ${reader.pageCount}.`;
  }
  return reader.goToPage(page - 1)
    ? null
    : `Page ${page} isn’t in the guided view.`;
}

/** Connects the dialog's controls. Returns what opens it. */
export function setUpPageJump(
  dialog: HTMLDialogElement,
  reader: PageReader,
): () => void {
  const input = dialog.querySelector("input")!;
  const count = dialog.querySelector("output")!;
  const error = dialog.querySelector("[role=alert]")!;

  function showError(text: string | null): void {
    error.textContent = text;
    input.setAttribute("aria-invalid", String(text !== null));
  }

  input.addEventListener("input", () => showError(null));
  dialog.querySelector("form")!.addEventListener("submit", (event) => {
    const problem = jumpToPage(input.value, reader);
    showError(problem);
    if (problem === null) return; // The form closes the dialog.
    event.preventDefault();
    input.focus();
    input.select();
  });
  dialog
    .querySelector("[type=button]")!
    .addEventListener("click", () => dialog.close());
  // The reader hears arrow keys on the document: they must not turn pages here.
  dialog.addEventListener("keydown", (event) => event.stopPropagation());

  return () => {
    showError(null);
    input.value = String((reader.pageIndex ?? 0) + 1);
    count.textContent = `of ${reader.pageCount}`;
    dialog.showModal();
    input.select();
  };
}
