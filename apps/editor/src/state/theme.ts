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
  // One tag for light, then one for dark. The browser uses the one that matches.
  const [light, dark] = doc.querySelectorAll('meta[name="theme-color"]');
  if (!light || !dark) return;
  const system = theme === "system";
  light.media = system
    ? "(prefers-color-scheme: light)"
    : theme === "light"
      ? "all"
      : "not all";
  dark.media = system
    ? "(prefers-color-scheme: dark)"
    : theme === "dark"
      ? "all"
      : "not all";
}
