import type { PanelPreferences } from "../state/preferences.js";
import { focusMoreButton } from "./tray-ids.js";

export type PanelName = keyof PanelPreferences;

/** The id of each panel's element, for its toggle to point at. */
export const PANEL_IDS: Record<PanelName, string> = {
  pages: "pages-panel",
  side: "side-panel",
};

/**
 * Focuses the button that shows and hides a panel, or More buttons while that
 * one is out of sight in the closed tray.
 */
export function focusPanelToggle(panel: PanelName) {
  const toggle = document.querySelector<HTMLElement>(
    `button[aria-controls="${PANEL_IDS[panel]}"]`,
  );
  toggle?.focus();
  if (!toggle || document.activeElement !== toggle) focusMoreButton();
}
