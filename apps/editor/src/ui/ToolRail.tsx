import { useEffect, useRef, useState } from "react";
import {
  Maximize,
  MousePointer2,
  SquareDashed,
  Waypoints,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react";
import type { Tool } from "../state/editor-store.js";
import { IconButton } from "./IconButton.js";
import { useZoomControls } from "./zoom-controls-state.js";

/** How long the zoom level must hold still before it is announced. */
const ANNOUNCE_DELAY_MS = 500;

const TOOLS: {
  tool: Tool;
  label: string;
  key: string;
  icon: LucideIcon;
}[] = [
  { tool: "select", label: "Select", key: "V", icon: MousePointer2 },
  { tool: "box", label: "Box", key: "B", icon: SquareDashed },
  { tool: "polygon", label: "Polygon", key: "P", icon: Waypoints },
];

interface ToolRailProps {
  tool: Tool;
  onTool: (tool: Tool) => void;
  /** The zoom level, where 100 is the fitted view. */
  percent: number;
  /** False while there is nothing to zoom. */
  canZoom: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}

/** The tool rail with the canvas's own zoom. */
export function CanvasToolRail({
  tool,
  onTool,
}: Pick<ToolRailProps, "tool" | "onTool">) {
  const { percent, canZoom, zoomIn, zoomOut, fit } = useZoomControls();
  return (
    <ToolRail
      tool={tool}
      onTool={onTool}
      percent={percent}
      canZoom={canZoom}
      onZoomIn={zoomIn}
      onZoomOut={zoomOut}
      onFit={fit}
    />
  );
}

/** The strip beside the canvas: drawing tools at the top, zoom at the bottom. */
export function ToolRail({
  tool,
  onTool,
  percent,
  canZoom,
  onZoomIn,
  onZoomOut,
  onFit,
}: ToolRailProps) {
  return (
    <div className="tool-rail">
      <div
        className="tool-rail-group"
        role="toolbar"
        aria-label="Tools"
        aria-orientation="vertical"
      >
        {TOOLS.map((t) => (
          <IconButton
            key={t.tool}
            label={t.label}
            icon={t.icon}
            keys={t.key}
            tooltipSide="right"
            aria-pressed={tool === t.tool}
            onClick={() => onTool(t.tool)}
          />
        ))}
      </div>
      <div
        className="tool-rail-group tool-rail-zoom"
        role="toolbar"
        aria-label="Zoom"
        aria-orientation="vertical"
      >
        <IconButton
          label="Zoom in"
          icon={ZoomIn}
          keys="+ (on the canvas)"
          tooltipSide="right"
          unavailable={!canZoom}
          onClick={onZoomIn}
        />
        <span className="tool-rail-level">
          <span className="visually-hidden">Zoom level </span>
          {percent}%
        </span>
        <IconButton
          label="Zoom out"
          icon={ZoomOut}
          keys="- (on the canvas)"
          tooltipSide="right"
          unavailable={!canZoom}
          onClick={onZoomOut}
        />
        <IconButton
          label="Fit the view to the canvas"
          icon={Maximize}
          keys="0 (on the canvas)"
          tooltipSide="right"
          unavailable={!canZoom}
          onClick={onFit}
        />
      </div>
      <ZoomAnnouncer percent={percent} />
    </div>
  );
}

/**
 * Tells screen readers the new zoom level once zooming stops. The visible
 * level changes many times during a wheel zoom, too often to read out.
 */
function ZoomAnnouncer({ percent }: { percent: number }) {
  const [message, setMessage] = useState("");
  const announced = useRef(percent);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (announced.current === percent) return;
      announced.current = percent;
      setMessage(`Zoom level ${percent}%`);
    }, ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [percent]);
  return (
    <span className="visually-hidden" role="status">
      {message}
    </span>
  );
}
