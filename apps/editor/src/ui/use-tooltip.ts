import { useState, type FocusEvent, type PointerEvent } from "react";
import { placeTooltip, type TooltipSide } from "./tooltip-position.js";

/** How long the pointer rests on a button before its tooltip shows. */
const HOVER_DELAY_MS = 400;

/** Hides the tooltip that is showing, so there is never more than one. */
let hideShown: (() => void) | null = null;

/** Whether the middle of an element is in the window and not scrolled away. */
function isInView(element: HTMLElement): boolean {
  const { left, top, width, height } = element.getBoundingClientRect();
  const hit = document.elementFromPoint(left + width / 2, top + height / 2);
  return element.contains(hit);
}

function createTooltip(side: TooltipSide) {
  let bubble: HTMLElement | null = null;
  /** The button the tooltip is showing for. */
  let shownFor: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const hide = () => {
    clearTimeout(timer);
    if (hideShown !== hide) return;
    hideShown = null;
    shownFor = null;
    document.removeEventListener("keydown", hide, true);
    document.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", hide);
    if (bubble?.matches(":popover-open")) bubble.hidePopover();
  };

  const place = (anchor: HTMLElement) => {
    if (!bubble) return;
    const { left, top } = placeTooltip(
      anchor.getBoundingClientRect(),
      bubble.getBoundingClientRect(),
      { width: window.innerWidth, height: window.innerHeight },
      side,
    );
    bubble.style.left = `${left}px`;
    bubble.style.top = `${top}px`;
  };

  // Focusing a button can scroll it into view, and that scroll event arrives
  // after the tooltip shows. So follow a focused button instead of hiding.
  const onScroll = () => {
    if (shownFor && shownFor === document.activeElement && isInView(shownFor))
      place(shownFor);
    else hide();
  };

  const show = (anchor: HTMLElement) => {
    clearTimeout(timer);
    if (!bubble || !anchor.isConnected || hideShown === hide) return;
    hideShown?.();
    hideShown = hide;
    shownFor = anchor;
    // It has no size until it is showing.
    bubble.showPopover();
    place(anchor);
    // Any key hides it: Esc dismisses it, and the arrow keys may be moving the
    // button. The key still does its usual job.
    document.addEventListener("keydown", hide, true);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", hide);
  };

  return {
    /** React passes null when the button goes away, maybe while it shows. */
    bubbleRef(element: HTMLElement | null) {
      if (!element) hide();
      bubble = element;
    },
    triggerProps: {
      onPointerEnter(event: PointerEvent<HTMLElement>) {
        // Touch has no hover, and a held button means a drag is passing over.
        if (event.pointerType === "touch" || event.buttons !== 0) return;
        const anchor = event.currentTarget;
        clearTimeout(timer);
        timer = setTimeout(() => show(anchor), HOVER_DELAY_MS);
      },
      onPointerLeave: hide,
      onPointerDown() {
        clearTimeout(timer);
        // It may belong to another button, which has keyboard focus.
        hideShown?.();
      },
      onFocus(event: FocusEvent<HTMLElement>) {
        if (event.currentTarget.matches(":focus-visible"))
          show(event.currentTarget);
      },
      onBlur: hide,
    },
  };
}

/**
 * Shows a tooltip on hover and on keyboard focus. Put `triggerProps` on the
 * button, and `bubbleRef` on a `popover="manual"` element:
 * a popover is drawn above the page, so scrolling panels can't cut it off.
 * `side` is read once, when the button first renders.
 */
export function useTooltip(side: TooltipSide = "below") {
  return useState(() => createTooltip(side))[0];
}
