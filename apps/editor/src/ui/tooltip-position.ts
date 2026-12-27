// Where a tooltip goes. No DOM, so it can be tested without a browser.

export interface AnchorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Space between the button and its tooltip, in CSS pixels. */
export const TOOLTIP_GAP = 6;
/** Space kept between the tooltip and the window's edges. */
export const TOOLTIP_MARGIN = 4;

/**
 * The tooltip's top left corner in the window: centred below the button, or
 * above it when there is no room below, and always inside the window's sides.
 */
export function placeTooltip(
  anchor: AnchorRect,
  tooltip: Size,
  viewport: Size,
): { left: number; top: number } {
  const centred = anchor.left + anchor.width / 2 - tooltip.width / 2;
  const maxLeft = viewport.width - tooltip.width - TOOLTIP_MARGIN;
  const left = Math.max(TOOLTIP_MARGIN, Math.min(centred, maxLeft));

  const below = anchor.top + anchor.height + TOOLTIP_GAP;
  const above = anchor.top - TOOLTIP_GAP - tooltip.height;
  const fitsBelow = below + tooltip.height + TOOLTIP_MARGIN <= viewport.height;
  const top = fitsBelow || above < TOOLTIP_MARGIN ? below : above;
  return { left, top };
}
