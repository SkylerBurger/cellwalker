import { CbzError } from "@panelwalker/cbz";

/** An open failure whose message is already fit to show to the user. */
export class BookLoadError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "BookLoadError";
  }
}

export const NO_PAGES_MESSAGE =
  "This file has no page images. A book needs PNG, JPEG, GIF, WebP or AVIF pages.";
export const NO_READABLE_PAGES_MESSAGE =
  "None of the pages in this file could be read, so there is nothing to edit.";
export const GENERIC_OPEN_ERROR =
  "Something went wrong while opening this file.";
export const LAUNCHED_FILE_ERROR =
  "That file could not be read. It may have been moved or deleted.";
export const NO_BOOK_FILE_MESSAGE =
  "That is not a CBZ file. Drop a .cbz or .zip file.";

const CBZ_MESSAGES: Partial<Record<CbzError["code"], string>> = {
  "invalid-zip":
    "This file is not a valid CBZ or ZIP archive, or it is damaged.",
  "page-too-large": "A page in this file is too large to open.",
  "corrupt-page": "This file is damaged and could not be read.",
  "unsupported-page":
    "This file uses encryption or compression that is not supported.",
  "page-not-found": "A page in this file could not be found.",
  closed: "The file was closed before it finished opening.",
};

/** A friendly message for any error from opening a book. */
export function describeLoadError(error: unknown): string {
  if (error instanceof BookLoadError) return error.message;
  if (error instanceof CbzError)
    return CBZ_MESSAGES[error.code] ?? GENERIC_OPEN_ERROR;
  return GENERIC_OPEN_ERROR;
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export interface WalkthroughNoticeInput {
  /** Issues with severity "error", not counting a byte-order mark. */
  invalidParts: number;
  duplicates: number;
  missingPages: number;
  resizedPages: number;
}

/** Notices for a walkthrough that was read from the archive, as is. */
export function walkthroughNotices(input: WalkthroughNoticeInput): string[] {
  const notices: string[] = [];
  if (input.invalidParts > 0) {
    notices.push(
      `${plural(input.invalidParts, "part", "parts")} of the walkthrough in this file could not be used and ${input.invalidParts === 1 ? "was" : "were"} ignored. Saving will drop ${input.invalidParts === 1 ? "it" : "them"}.`,
    );
  }
  if (input.duplicates > 0) {
    notices.push(
      `The walkthrough in this file repeated ${plural(input.duplicates, "id or page", "ids or pages")}. ${input.duplicates === 1 ? "It was" : "They were"} repaired.`,
    );
  }
  if (input.missingPages > 0) {
    notices.push(
      `${plural(input.missingPages, "page", "pages")} listed in the walkthrough ${input.missingPages === 1 ? "is" : "are"} missing from this file. Views that use ${input.missingPages === 1 ? "it" : "them"} cannot be shown correctly.`,
    );
  }
  if (input.resizedPages > 0) {
    notices.push(
      `${plural(input.resizedPages, "page", "pages")} ${input.resizedPages === 1 ? "has" : "have"} a different size from the walkthrough, so cells may be misaligned.`,
    );
  }
  return notices;
}

export function unreadablePagesNotice(files: readonly string[]): string {
  const shown = files.slice(0, 3).join(", ");
  const more = files.length > 3 ? ` and ${files.length - 3} more` : "";
  return `${plural(files.length, "page", "pages")} could not be read and ${files.length === 1 ? "was" : "were"} left out of the new walkthrough: ${shown}${more}.`;
}

export function unusableWalkthroughNotice(reason: string): string {
  return `The walkthrough in this file can't be used (${reason}). A new one was started, and saving will replace the old one.`;
}

/**
 * Shown briefly when a book opens. Nothing for a walkthrough that can't be
 * used: `unusableWalkthroughNotice` already says what happened.
 */
export function openedMessage(
  source: "archive" | "new" | "replaced",
): string | null {
  switch (source) {
    case "archive":
      return "Walkthrough found";
    case "new":
      return "No walkthrough found, started a new one";
    case "replaced":
      return null;
  }
}

export function noPrivateCopyNotice(): string {
  return "There was not enough room to make a working copy of this file, so Save will download it instead of asking where to save.";
}

export const UNUSABLE_REASONS = {
  newerVersion:
    "it was made with a newer version of the format, so try a newer version of this app",
  invalid: "it is not a valid walkthrough",
  tooLarge: "it is too large",
  unreadable: "it could not be read",
} as const;
