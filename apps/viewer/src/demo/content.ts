import type { Issue, Walkthrough } from "@cellwalker/format";
import type { PageSource } from "@cellwalker/player";

/** Something the demo can play: a walkthrough and where its pages come from. */
export interface Content {
  name: string;
  walkthrough: Walkthrough;
  source: PageSource;
  /** Page files absent from the archive; the player skips their views. */
  missingFiles?: ReadonlySet<string>;
  /** Parse issues and other things worth telling the reader. */
  issues: Issue[];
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
