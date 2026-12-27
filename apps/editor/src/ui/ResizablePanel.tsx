import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { preferencesStore, usePreferences } from "../state/app-preferences.js";
import { widthLimits } from "../state/panel-width.js";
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
 * it mounted. A drag only re-renders this component, not `children`, and is
 * saved when it ends.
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

  const width = preview ?? saved;
  const handle = (
    <ResizeHandle
      panel={panel}
      width={shown}
      limits={limits}
      remPx={remPx}
      measure={measure}
      onPreview={setPreview}
      onCommit={(next) => {
        setPreview(null);
        preferencesStore.getState().updatePanelWidths({ [panel]: next });
      }}
    />
  );
  return (
    <Element
      ref={ref}
      id={PANEL_IDS[panel]}
      className={className}
      aria-label={label}
      hidden={!open}
      // No width of its own means the default from the CSS.
      style={width === null ? undefined : { width: `${width}rem` }}
    >
      {/* Tab order follows the screen, left to right. */}
      {panel === "side" && handle}
      {children}
      {panel === "pages" && handle}
    </Element>
  );
}
