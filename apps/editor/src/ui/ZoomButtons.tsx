import { useEffect, useRef, useState } from "react";
import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { IconButton } from "./IconButton.js";
import type { ZoomControls } from "./zoom-controls-state.js";

/** How long the zoom level must hold still before it is announced. */
const ANNOUNCE_DELAY_MS = 500;

/** Zoom out and in around the zoom level, and Fit. */
export function ZoomButtons({
  percent,
  canZoom,
  zoomIn,
  zoomOut,
  fit,
}: ZoomControls) {
  return (
    <div className="bar-group" role="toolbar" aria-label="Zoom">
      <IconButton
        label="Zoom out"
        icon={ZoomOut}
        keys="- (on the canvas)"
        unavailable={!canZoom}
        onClick={zoomOut}
      />
      <span className="zoom-level">
        <span className="visually-hidden">Zoom level </span>
        {percent}%
      </span>
      <IconButton
        label="Zoom in"
        icon={ZoomIn}
        keys="+ (on the canvas)"
        unavailable={!canZoom}
        onClick={zoomIn}
      />
      <IconButton
        label="Fit the view to the canvas"
        icon={Maximize}
        keys="0 (on the canvas)"
        unavailable={!canZoom}
        onClick={fit}
      />
    </div>
  );
}

/**
 * Tells screen readers the new zoom level once zooming stops. The visible
 * level changes many times during a wheel zoom, too often to read out. It is
 * apart from the buttons so that it also speaks while they are not shown.
 */
export function ZoomAnnouncer({ percent }: { percent: number }) {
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
