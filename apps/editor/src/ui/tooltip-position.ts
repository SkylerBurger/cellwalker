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

/** Which side of the button the tooltip opens on, when there is room. */
export type TooltipSide = "below" | "right";

/** Space between the button and its tooltip, in CSS pixels. */
export const TOOLTIP_GAP = 6;
/** Space kept between the tooltip and the window's edges. */
export const TOOLTIP_MARGIN = 4;

/**
 * The tooltip's top left corner in the window: centred below the button, or
 * above it when there is no room below, and always inside the window's sides.
 * With `side` "right" it is centred beside the button instead, unless there is
 * no room there.
 */
export function placeTooltip(
  anchor: AnchorRect,
  tooltip: Size,
  viewport: Size,
  side: TooltipSide = "below",
): { left: number; top: number } {
  if (side === "right") {
    const beside = anchor.left + anchor.width + TOOLTIP_GAP;
    if (beside + tooltip.width + TOOLTIP_MARGIN <= viewport.width) {
      const middle = anchor.top + anchor.height / 2 - tooltip.height / 2;
      const maxTop = viewport.height - tooltip.height - TOOLTIP_MARGIN;
      return {
        left: beside,
        top: Math.max(TOOLTIP_MARGIN, Math.min(middle, maxTop)),
      };
    }
  }

  const centred = anchor.left + anchor.width / 2 - tooltip.width / 2;
  const maxLeft = viewport.width - tooltip.width - TOOLTIP_MARGIN;
  const left = Math.max(TOOLTIP_MARGIN, Math.min(centred, maxLeft));

  const below = anchor.top + anchor.height + TOOLTIP_GAP;
  const above = anchor.top - TOOLTIP_GAP - tooltip.height;
  const fitsBelow = below + tooltip.height + TOOLTIP_MARGIN <= viewport.height;
  const top = fitsBelow || above < TOOLTIP_MARGIN ? below : above;
  return { left, top };
}
