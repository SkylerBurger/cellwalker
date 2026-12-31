/** The id of the button bar's tray, for More buttons to point at. */
export const TRAY_ID = "button-tray";

/** The id of the More buttons button, which opens the tray. */
export const MORE_BUTTON_ID = "more-buttons";

export function focusMoreButton() {
  document.getElementById(MORE_BUTTON_ID)?.focus();
}
