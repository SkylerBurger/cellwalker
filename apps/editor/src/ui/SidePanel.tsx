import { useState } from "react";
import { useEditor } from "../state/app-store.js";
import { BookTab } from "./BookTab.js";
import { CellList } from "./CellList.js";
import { Tabs, type TabItem } from "./Tabs.js";
import { ViewTab } from "./ViewTab.js";

type SidePanelTab = "cells" | "view" | "book";

/**
 * The panel beside the canvas. Only the user changes the tab: selecting or
 * drawing a cell on the canvas leaves it alone.
 */
export function SidePanel() {
  const [tab, setTab] = useState<SidePanelTab>("cells");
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
    <aside className="side-panel" aria-label="Side panel">
      <Tabs<SidePanelTab>
        label="Side panel"
        tabs={tabs}
        selected={tab}
        onSelect={setTab}
      />
    </aside>
  );
}
