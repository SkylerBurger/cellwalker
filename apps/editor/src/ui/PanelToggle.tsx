import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect } from "react";
import { preferencesStore, usePreferences } from "../state/app-preferences.js";
import { IconButton } from "./IconButton.js";
import { focusPanelToggle, PANEL_IDS, type PanelName } from "./panel-ids.js";

const LABELS: Record<PanelName, string> = {
  pages: "Views panel",
  side: "Side panel",
};

/**
 * The tab on a panel's inner edge, which hides and shows the panel. It stays at
 * the window's edge while the panel is hidden. The name stays the same, and
 * `aria-expanded` says whether the panel is open.
 */
export function PanelToggle({ panel }: { panel: PanelName }) {
  const open = usePreferences((s) => s.panels[panel]);

  // Don't leave focus in a panel that was just hidden. Clicking the button
  // doesn't always focus it (Safari), and another tab can hide the panel too.
  useLayoutEffect(() => {
    if (open) return;
    const element = document.getElementById(PANEL_IDS[panel]);
    if (element?.contains(document.activeElement)) focusPanelToggle(panel);
  }, [open, panel]);

  return (
    <div className={`panel-tab-anchor panel-tab-anchor-${panel}`}>
      <IconButton
        className="panel-tab"
        label={LABELS[panel]}
        // Points the way the panel's edge will go.
        icon={(panel === "pages") === open ? ChevronLeft : ChevronRight}
        tooltipSide={panel === "pages" ? "right" : "below"}
        aria-expanded={open}
        aria-controls={PANEL_IDS[panel]}
        onClick={() =>
          preferencesStore.getState().updatePanels({ [panel]: !open })
        }
      />
    </div>
  );
}
