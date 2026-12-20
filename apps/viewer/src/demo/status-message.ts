// What the demo's status line says. Pure: no DOM.

export interface StatusView {
  text: string;
  tone: "info" | "error";
}

/** The most page-failure messages kept at once; older ones are dropped. */
export const MAX_PAGE_ERRORS = 3;
/** The most notices kept at once; older ones are dropped. */
export const MAX_NOTICES = 3;

/**
 * The status line has two parts. The current message (loading, a boundary, a
 * start-up failure) is replaced by whatever comes next. Notices (why a book
 * opened in page mode, a suggestion) and page-failure messages are kept, below
 * it, until `clearSticky`: the player emits a `step` or `loading` event right
 * after them, and that must not wipe them. Notices are information; a
 * page-failure message makes the whole status an error.
 */
export class StatusMessage {
  private message: StatusView = { text: "", tone: "info" };
  private notices: string[] = [];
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

  /** Keeps an informational message until the next `clearSticky`. */
  addNotice(text: string): void {
    this.notices.push(text);
    if (this.notices.length > MAX_NOTICES) this.notices.shift();
  }

  /** Drops notices and page-failure messages: for a user action or a new book. */
  clearSticky(): void {
    this.notices = [];
    this.pageErrors = [];
  }

  view(): StatusView {
    const lines = [
      ...(this.message.text === "" ? [] : [this.message.text]),
      ...this.notices,
      ...this.pageErrors,
    ];
    const error = this.pageErrors.length > 0 || this.message.tone === "error";
    return { text: lines.join("\n"), tone: error ? "error" : "info" };
  }
}
