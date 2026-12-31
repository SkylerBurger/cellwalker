import { LayoutGrid } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { editorStore } from "../state/app-store.js";
import { focusCanvas } from "./canvas-focus.js";
import { FullscreenButton } from "./FullscreenButton.js";
import { IconButton } from "./IconButton.js";
import { PanelToggle } from "./PanelToggle.js";
import { shortcutKeys } from "./shortcuts.js";
import { focusMoreButton, MORE_BUTTON_ID, TRAY_ID } from "./tray-ids.js";
import { keepTray, leaveTray } from "./tray-state.js";
import { runShortcut } from "./use-shortcuts.js";
import { ViewField } from "./ViewField.js";
import { ZoomButtons } from "./ZoomButtons.js";
import type { ZoomControls } from "./zoom-controls-state.js";

interface TrayProps {
  shown: boolean;
  /** The polygon buttons are taking the tray's place. */
  drawing: boolean;
  loading: boolean;
  /** The selected view, counted from 0. */
  selectedView: number;
  viewCount: number;
  zoom: ZoomControls;
}

/**
 * The bar's second row, with the buttons used less often. It stays in the page
 * while hidden, for More buttons to point at.
 */
export function Tray({
  shown,
  drawing,
  loading,
  selectedView,
  viewCount,
  zoom,
}: TrayProps) {
  const ref = useRef<HTMLDivElement>(null);

  // Don't leave focus in a tray that was just hidden.
  useLayoutEffect(() => {
    if (shown || !ref.current?.contains(document.activeElement)) return;
    if (drawing) focusCanvas();
    else focusMoreButton();
  }, [shown, drawing]);

  return (
    <div
      ref={ref}
      id={TRAY_ID}
      className="bar-row bar-second-row"
      hidden={!shown}
      onBlur={(event) => {
        // Still focused: it is the window that lost the focus.
        if (document.activeElement === event.target) return;
        const next = event.relatedTarget;
        if (next && event.currentTarget.contains(next)) return;
        if (next?.id === MORE_BUTTON_ID) keepTray();
        else leaveTray();
      }}
    >
      <ViewField
        selected={selectedView}
        count={viewCount}
        disabled={loading}
        onPrevious={() => runShortcut("view-previous")}
        onNext={() => runShortcut("view-next")}
        onGo={(index) => editorStore.getState().selectView(index)}
        onLeave={focusCanvas}
      />
      <IconButton
        label="Find a view"
        icon={LayoutGrid}
        keys={shortcutKeys("page-grid")}
        aria-haspopup="dialog"
        unavailable={loading || viewCount === 0}
        onClick={() => runShortcut("page-grid")}
      />
      <span className="bar-separator" aria-hidden="true" />
      <ZoomButtons {...zoom} canZoom={zoom.canZoom && !loading} />
      <span className="bar-separator" aria-hidden="true" />
      <FullscreenButton />
      {/* Here until the panels have tabs of their own. */}
      <PanelToggle panel="pages" />
      <PanelToggle panel="side" />
    </div>
  );
}
