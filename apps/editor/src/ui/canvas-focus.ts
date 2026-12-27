/** The id of the page canvas, which takes the drawing and zoom keys. */
export const CANVAS_ID = "page-canvas";

export function focusCanvas() {
  document.getElementById(CANVAS_ID)?.focus({ preventScroll: true });
}
