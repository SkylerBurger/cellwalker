import type { Issue } from "@panelwalker/format";
import type { ReaderBook } from "@panelwalker/player";

/** Something the demo can open: a book for the reader and what to tell about it. */
export interface Content {
  name: string;
  book: ReaderBook;
  /** Things worth telling the reader about the file itself. */
  notes: string[];
  /** Frees what the content holds (an open archive); never throws. */
  dispose(): Promise<void>;
}

/** One line for the status area, from the parse issues. */
export function describeIssues(issues: readonly Issue[]): string | null {
  if (issues.length === 0) return null;
  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.length - errors;
  const first = issues[0]!;
  const parts = [
    errors > 0 ? `${errors} error${errors === 1 ? "" : "s"}` : null,
    warnings > 0 ? `${warnings} warning${warnings === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  return `Walkthrough issues: ${parts.join(", ")}. First: ${first.message}`;
}
