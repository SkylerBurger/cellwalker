import { useState } from "react";
import { usePreferences } from "../state/app-preferences.js";
import { useEditor } from "../state/app-store.js";
import { BookTab } from "./BookTab.js";
import { CellList } from "./CellList.js";
import { PANEL_IDS } from "./panel-ids.js";
import { Tabs, type TabItem } from "./Tabs.js";
import { ViewTab } from "./ViewTab.js";

type SidePanelTab = "cells" | "view" | "book";

/**
 * The panel beside the canvas. Only the user changes the tab: selecting or
 * drawing a cell on the canvas leaves it alone. Hiding the panel keeps it
 * mounted, so it comes back on the same tab.
 */
export function SidePanel() {
  const [tab, setTab] = useState<SidePanelTab>("cells");
  const open = usePreferences((s) => s.panels.side);
  const cellCount = useEditor(
    (s) => s.walkthrough?.views[s.selectedView]?.cells.length ?? 0,
  );

  const tabs: TabItem<SidePanelTab>[] = [
    {
      id: "cells",
      label: (
        <>
          Cells <span className="tab-count">{cellCount}</span>
        </>
      ),
      content: <CellList />,
    },
    { id: "view", label: "View", content: <ViewTab /> },
    { id: "book", label: "Book", content: <BookTab /> },
  ];

  return (
    <aside
      id={PANEL_IDS.side}
      className="side-panel"
      aria-label="Side panel"
      hidden={!open}
    >
      <Tabs<SidePanelTab>
        label="Side panel"
        tabs={tabs}
        selected={tab}
        onSelect={setTab}
      />
    </aside>
  );
}
