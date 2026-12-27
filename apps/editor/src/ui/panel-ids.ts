import type { PanelPreferences } from "../state/preferences.js";

export type PanelName = keyof PanelPreferences;

/** The id of each panel's element, for its toggle to point at. */
export const PANEL_IDS: Record<PanelName, string> = {
  pages: "pages-panel",
  side: "side-panel",
};
