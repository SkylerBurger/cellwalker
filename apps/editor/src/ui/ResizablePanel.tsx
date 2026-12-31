import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { preferencesStore, usePreferences } from "../state/app-preferences.js";
import { clampWidth, sameWidth, widthLimits } from "../state/panel-width.js";
import { PANEL_IDS, type PanelName } from "./panel-ids.js";
import { ResizeHandle } from "./ResizeHandle.js";

const rootFontSize = () =>
  parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

function subscribeToWindowSize(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

interface ResizablePanelProps {
  panel: PanelName;
  as: "nav" | "aside";
  className: string;
  label: string;
  children: ReactNode;
}

/**
 * A panel beside the canvas, which the user can hide and resize. Hiding keeps
 * it mounted. A new width only re-renders this component, not `children`, and
 * is saved when the drag ends. Collapsing and opening during a drag is saved
 * straight away, like a press of the header button.
 */
export function ResizablePanel({
  panel,
  as: Element,
  className,
  label,
  children,
}: ResizablePanelProps) {
  const open = usePreferences((s) => s.panels[panel]);
  const saved = usePreferences((s) => s.panelWidths[panel]);
  const [preview, setPreview] = useState<number | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const ref = useRef<HTMLElement>(null);

  const windowPx = useSyncExternalStore(
    subscribeToWindowSize,
    () => window.innerWidth,
  );
  const remPx = useSyncExternalStore(subscribeToWindowSize, rootFontSize);
  const limits = widthLimits(panel, windowPx / remPx);

  const measure = useCallback(
    () => (ref.current?.getBoundingClientRect().width ?? 0) / rootFontSize(),
    [],
  );

  // The CSS decides the default width and the cap, so the handle reports what
  // is on screen. A hidden panel has no width: keep the last one.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const width = measure();
      if (width > 0) setShown(width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure]);

  function setOpen(next: boolean) {
    const { panels, updatePanels } = preferencesStore.getState();
    if (panels[panel] !== next) updatePanels({ [panel]: next });
  }

  function saveWidth(next: number | null) {
    setPreview(null);
    // A small window can cap the saved width: keep it if this looks the same.
    if (
      next !== null &&
      saved !== null &&
      sameWidth(next, clampWidth(saved, limits))
    ) {
      return;
    }
    preferencesStore.getState().updatePanelWidths({ [panel]: next });
  }

  const width = preview ?? saved;
  const handle = (
    <ResizeHandle
      panel={panel}
      open={open}
      width={shown}
      limits={limits}
      remPx={remPx}
      measure={measure}
      onDrag={(next) => {
        setPreview(next);
        setOpen(next !== null);
      }}
      onReset={(next) => {
        setPreview(null);
        setOpen(next);
      }}
      onCommit={saveWidth}
    />
  );
  return (
    <>
      {/* Tab order follows the screen, left to right. */}
      {panel === "side" && handle}
      <Element
        ref={ref}
        id={PANEL_IDS[panel]}
        className={className}
        aria-label={label}
        hidden={!open}
        // No width of its own means the default from the CSS.
        style={width === null ? undefined : { width: `${width}rem` }}
      >
        {children}
      </Element>
      {panel === "pages" && handle}
    </>
  );
}
