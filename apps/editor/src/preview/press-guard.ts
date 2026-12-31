/** Longer than the second press of a double-click usually takes. */
const GUARD_MS = 400;

const PRESS_EVENTS = [
  "pointerdown",
  "mousedown",
  "touchstart",
  "click",
  "dblclick",
];

/**
 * Ignores mouse, pen and touch presses inside `target` for a moment after
 * `arm`. Preview's bar changes when editing starts or ends, so the second press
 * of a double-click would land on another control, or on the page. A press that
 * was ignored gives no click either, however late it is released. Keyboard
 * clicks are let through.
 */
export function attachPressGuard(
  target: EventTarget,
  now: () => number = () => performance.now(),
): { arm(): void; detach(): void } {
  let until = -Infinity;
  let ignoring = false;
  const onPress = (event: Event) => {
    const isClick = event.type === "click" || event.type === "dblclick";
    // A click made with the keyboard counts no presses.
    if (isClick && (event as MouseEvent).detail === 0) return;
    // The first event of a press decides for the rest of it.
    if (event.type === "pointerdown") ignoring = now() < until;
    if (!ignoring) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  // Not passive, or a touch could not be prevented.
  const options = { capture: true, passive: false };
  for (const type of PRESS_EVENTS)
    target.addEventListener(type, onPress, options);
  return {
    arm() {
      until = now() + GUARD_MS;
    },
    detach() {
      for (const type of PRESS_EVENTS)
        target.removeEventListener(type, onPress, options);
    },
  };
}
