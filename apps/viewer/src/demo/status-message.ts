// What the demo's status line says. Pure: no DOM.

export interface StatusView {
  text: string;
  tone: "info" | "error";
}

/** The most page-failure messages kept at once; older ones are dropped. */
export const MAX_PAGE_ERRORS = 3;

/**
 * The status line has two parts. The current message (loading, a boundary, a
 * start-up failure) is replaced by whatever comes next. Page-failure messages
 * are kept, below it, until `clearPageErrors`: the player emits a `step` or
 * `loading` event right after a skipped view, and that must not wipe them.
 */
export class StatusMessage {
  private message: StatusView = { text: "", tone: "info" };
  private pageErrors: string[] = [];

  /** Replaces the current message; page-failure messages stay. */
  set(text: string, tone: "info" | "error" = "info"): void {
    this.message = { text, tone };
  }

  /** Keeps a page-failure message until the next `clearPageErrors`. */
  addPageError(text: string): void {
    this.pageErrors.push(text);
    if (this.pageErrors.length > MAX_PAGE_ERRORS) this.pageErrors.shift();
  }

  /** For a user action or a content change. */
  clearPageErrors(): void {
    this.pageErrors = [];
  }

  view(): StatusView {
    const lines = [
      ...(this.message.text === "" ? [] : [this.message.text]),
      ...this.pageErrors,
    ];
    const error = this.pageErrors.length > 0 || this.message.tone === "error";
    return { text: lines.join("\n"), tone: error ? "error" : "info" };
  }
}
