import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { preferencesStore, usePreferences } from "../state/app-preferences.js";
import { clampWidth, sameWidth, widthLimits } from "../state/panel-width.js";
import { PanelToggle } from "./PanelToggle.js";
import { PANEL_IDS, type PanelName } from "./panel-ids.js";
import { PanelShownContext } from "./panel-shown.js";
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
 * is saved when the drag ends, as is collapsing or opening it.
 *
 * Until then, a panel dragged in only looks collapsed. Really hiding it would
 * lose the focus and scroll position inside it, and the drag can still go back.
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
  /** What a drag under way shows: a width, or null for collapsed. */
  const [drag, setDrag] = useState<{ width: number | null } | null>(null);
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

  /** The panel's width without one of its own. It must be on screen. */
  function defaultWidth(): number {
    const element = ref.current;
    if (!element) return 0;
    const { width } = element.style;
    element.style.width = "";
    const result = measure();
    element.style.width = width;
    return result;
  }

  function collapse() {
    setDrag(null);
    preferencesStore.getState().updatePanels({ [panel]: false });
  }

  function commit(next: number | null) {
    setDrag(null);
    const { updatePanels, updatePanelWidths } = preferencesStore.getState();
    if (!open) updatePanels({ [panel]: true });
    // Keep what is saved if it looks the same: a small window can cap a saved
    // width, and a panel at its default should go on following it.
    const current = saved === null ? defaultWidth() : clampWidth(saved, limits);
    if (next === null || !sameWidth(next, current)) {
      updatePanelWidths({ [panel]: next });
    }
  }

  const rendered = open || (drag !== null && drag.width !== null);
  const tucked = open && drag !== null && drag.width === null;
  const width = tucked ? limits.min : (drag?.width ?? saved);
  // No width of its own means the default from the CSS.
  const style: CSSProperties = width === null ? {} : { width: `${width}rem` };
  if (tucked) {
    // Takes no space, and can't be seen or clicked.
    style[panel === "pages" ? "marginRight" : "marginLeft"] =
      `-${limits.min}rem`;
    style.opacity = 0;
    style.pointerEvents = "none";
  }
  const edge = (
    <>
      <ResizeHandle
        panel={panel}
        open={open}
        width={shown}
        limits={limits}
        remPx={remPx}
        measure={measure}
        onDrag={(next) => setDrag({ width: next })}
        onReset={() => setDrag(null)}
        onCollapse={collapse}
        onCommit={commit}
      />
      <PanelToggle panel={panel} />
    </>
  );
  return (
    <>
      {/* Tab order follows the screen, left to right. */}
      {panel === "side" && edge}
      <Element
        ref={ref}
        id={PANEL_IDS[panel]}
        className={className}
        aria-label={label}
        hidden={!rendered}
        style={style}
      >
        <PanelShownContext value={rendered}>{children}</PanelShownContext>
      </Element>
      {panel === "pages" && edge}
    </>
  );
}
