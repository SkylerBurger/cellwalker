import {
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { useLayoutEffect } from "react";
import { preferencesStore, usePreferences } from "../state/app-preferences.js";
import { IconButton } from "./IconButton.js";
import { focusPanelToggle, PANEL_IDS, type PanelName } from "./panel-ids.js";

const TOGGLES = {
  pages: { label: "Views panel", open: PanelLeftClose, closed: PanelLeftOpen },
  side: { label: "Side panel", open: PanelRightClose, closed: PanelRightOpen },
};

/**
 * Hides and shows a panel beside the canvas. The name stays the same, and
 * `aria-expanded` says whether the panel is open.
 */
export function PanelToggle({ panel }: { panel: PanelName }) {
  const open = usePreferences((s) => s.panels[panel]);
  const { label, ...icons } = TOGGLES[panel];

  // Don't leave focus in a panel that was just hidden. Clicking the button
  // doesn't always focus it (Safari), and another tab can hide the panel too.
  useLayoutEffect(() => {
    if (open) return;
    const element = document.getElementById(PANEL_IDS[panel]);
    if (element?.contains(document.activeElement)) focusPanelToggle(panel);
  }, [open, panel]);

  return (
    <IconButton
      label={label}
      icon={open ? icons.open : icons.closed}
      aria-expanded={open}
      aria-controls={PANEL_IDS[panel]}
      onClick={() =>
        preferencesStore.getState().updatePanels({ [panel]: !open })
      }
    />
  );
}
