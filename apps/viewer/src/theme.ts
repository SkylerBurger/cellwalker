/** "system" follows the device's light or dark setting. */
export type Theme = "system" | "light" | "sepia" | "dark";

export const THEME_KEY = "cellwalker-viewer:theme";

/** The saved theme, or dark if there is none or it is damaged. */
export function loadTheme(storage: Storage | null): Theme {
  try {
    const saved = storage?.getItem(THEME_KEY);
    if (saved === "system" || saved === "light" || saved === "sepia") {
      return saved;
    }
  } catch {
    // Storage is blocked.
  }
  return "dark";
}

export function saveTheme(storage: Storage | null, theme: Theme): void {
  try {
    storage?.setItem(THEME_KEY, theme);
  } catch {
    // Quota exceeded or storage disabled: the choice lasts until reload.
  }
}

/** The parts of `Document` that matter here. */
export interface ThemeDocument {
  documentElement: { dataset: Record<string, string | undefined> };
  querySelectorAll(selector: string): Iterable<{ media: string }>;
}

/**
 * Shows the page in the theme: style.css reads `data-theme`. The script in
 * index.html does the same before the first paint, so change both together.
 */
export function applyTheme(theme: Theme, doc: ThemeDocument): void {
  doc.documentElement.dataset.theme = theme;
  // One tag per look, in this order. The browser uses the one that matches.
  const looks = ["light", "sepia", "dark"];
  for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) {
    const look = looks.shift();
    if (theme !== "system") meta.media = look === theme ? "all" : "not all";
    else if (look === "sepia") meta.media = "not all";
    else meta.media = `(prefers-color-scheme: ${look})`;
  }
}
