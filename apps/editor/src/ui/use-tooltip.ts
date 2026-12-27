import { useState, type FocusEvent, type PointerEvent } from "react";
import { placeTooltip } from "./tooltip-position.js";

/** How long the pointer rests on a button before its tooltip shows. */
const HOVER_DELAY_MS = 400;
/** Time to move the pointer across the gap from the button to its tooltip. */
const LEAVE_DELAY_MS = 120;

/** Hides the tooltip that is showing, so there is never more than one. */
let hideShown: (() => void) | null = null;

function createTooltip() {
  let bubble: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const hide = () => {
    clearTimeout(timer);
    if (hideShown !== hide) return;
    hideShown = null;
    document.removeEventListener("keydown", hide, true);
    document.removeEventListener("scroll", hide, true);
    window.removeEventListener("resize", hide);
    if (bubble?.matches(":popover-open")) bubble.hidePopover();
  };

  const show = (anchor: HTMLElement) => {
    clearTimeout(timer);
    if (!bubble || !anchor.isConnected || hideShown === hide) return;
    hideShown?.();
    hideShown = hide;
    // It has no size until it is showing.
    bubble.showPopover();
    const { left, top } = placeTooltip(
      anchor.getBoundingClientRect(),
      bubble.getBoundingClientRect(),
      { width: window.innerWidth, height: window.innerHeight },
    );
    bubble.style.left = `${left}px`;
    bubble.style.top = `${top}px`;
    // Any key hides it: Esc dismisses it, and the arrow keys may be moving the
    // button. The key still does its usual job.
    document.addEventListener("keydown", hide, true);
    document.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
  };

  const hideSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(hide, LEAVE_DELAY_MS);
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
      onPointerLeave: hideSoon,
      onPointerDown() {
        clearTimeout(timer);
        // It may be the last button's, still waiting to hide.
        hideShown?.();
      },
      onFocus(event: FocusEvent<HTMLElement>) {
        if (event.currentTarget.matches(":focus-visible"))
          show(event.currentTarget);
      },
      onBlur: hide,
    },
    bubbleProps: {
      onPointerEnter: () => clearTimeout(timer),
      onPointerLeave: hideSoon,
    },
  };
}

/**
 * Shows a tooltip on hover and on keyboard focus. Put `triggerProps` on the
 * button, and `bubbleRef` and `bubbleProps` on a `popover="manual"` element:
 * a popover is drawn above the page, so scrolling panels can't cut it off.
 */
export function useTooltip() {
  return useState(createTooltip)[0];
}
