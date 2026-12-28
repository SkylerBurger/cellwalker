/**
 * Whether a space key press belongs to the surface: it (or nothing) has focus,
 * or the mouse is over it and focus was only left behind by a click, e.g. on a
 * thumbnail or blank space in the side panel. Text fields and controls reached
 * by keyboard keep their space.
 */
function spaceBelongsTo(
  target: EventTarget | null,
  surface: Element,
  focusedByKeyboard: boolean,
) {
  if (
    target === surface ||
    target === document.body ||
    target === document.documentElement
  ) {
    return true;
  }
  return (
    target instanceof HTMLElement &&
    target.matches("button, input[type=range], [role=tabpanel]") &&
    !focusedByKeyboard &&
    surface.matches(":hover")
  );
}

/**
 * Reports Space being held for a surface that pans while it is. Typing and
 * buttons elsewhere keep their space. `getSurface` is asked at each press; null
 * means the press is not for it. Losing window focus counts as a release.
 * Returns a function that stops listening.
 */
export function listenForSpace(
  getSurface: () => HTMLElement | null,
  onChange: (down: boolean) => void,
): () => void {
  // Noted as focus arrives, or now for what already has it: a key press makes
  // the focused element match :focus-visible before its keydown event, even if
  // a click focused it.
  let focusedByKeyboard =
    document.activeElement?.matches(":focus-visible") ?? false;
  const onFocusIn = (event: FocusEvent) => {
    focusedByKeyboard =
      event.target instanceof Element && event.target.matches(":focus-visible");
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== " " || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const surface = getSurface();
    if (!surface || !spaceBelongsTo(event.target, surface, focusedByKeyboard)) {
      return;
    }
    event.preventDefault();
    // Take focus from a clicked button, so releasing space can't press it.
    surface.focus({ preventScroll: true });
    onChange(true);
  };
  const release = () => onChange(false);
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === " ") release();
  };
  window.addEventListener("focusin", onFocusIn);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", release);
  return () => {
    window.removeEventListener("focusin", onFocusIn);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", release);
  };
}
