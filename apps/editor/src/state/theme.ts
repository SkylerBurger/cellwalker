import type { Theme } from "./preferences.js";

/** The parts of `Document` that matter here. */
export interface ThemeDocument {
  documentElement: { dataset: Record<string, string | undefined> };
  querySelectorAll(selector: string): Iterable<{ media: string }>;
}

/**
 * Shows the page in the theme. index.css reads `data-theme`; without it, the
 * page follows the system. The script in index.html does the same before the
 * first paint, so change both together.
 */
export function applyTheme(theme: Theme, doc: ThemeDocument): void {
  if (theme === "system") delete doc.documentElement.dataset.theme;
  else doc.documentElement.dataset.theme = theme;
  // One tag per look, in this order. The browser uses the one that matches.
  const looks = ["light", "sepia", "dark"];
  for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) {
    const look = looks.shift();
    if (theme !== "system") meta.media = look === theme ? "all" : "not all";
    else if (look === "sepia") meta.media = "not all";
    else meta.media = `(prefers-color-scheme: ${look})`;
  }
}
