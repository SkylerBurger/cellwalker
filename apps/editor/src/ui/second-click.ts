/** The longest double click, in milliseconds, on most systems. */
const DOUBLE_CLICK_MS = 500;
/** How far the pointer may drift between the two clicks, in CSS pixels. */
const DRIFT_PX = 10;

const EVENTS = ["pointerdown", "mousedown", "click", "dblclick"] as const;

/**
 * Call from a click that removes what was clicked. If it was the first half of
 * a double click, the second half does not reach whatever was behind.
 */
export function swallowSecondClick(first: {
  clientX: number;
  clientY: number;
}) {
  function swallow(event: MouseEvent) {
    const distance = Math.hypot(
      event.clientX - first.clientX,
      event.clientY - first.clientY,
    );
    if (distance > DRIFT_PX) return;
    event.preventDefault();
    event.stopPropagation();
  }
  // Later, so that the first click itself still gets through.
  setTimeout(() => {
    for (const type of EVENTS) window.addEventListener(type, swallow, true);
  });
  setTimeout(() => {
    for (const type of EVENTS) window.removeEventListener(type, swallow, true);
  }, DOUBLE_CLICK_MS);
}
