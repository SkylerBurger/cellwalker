import { flushSync } from "react-dom";
import { getPolygonDraft } from "./polygon-draft-state.js";
import { openTrayForField } from "./tray-state.js";

/** The id of the view number field, in the button bar's tray. */
export const VIEW_FIELD_ID = "view-field";

/**
 * Focuses the view number field, opening the tray if need be. Does nothing
 * while a polygon is being drawn, when the tray is away, or without views.
 */
export function focusViewField() {
  const field = document.getElementById(VIEW_FIELD_ID);
  if (!field || getPolygonDraft()) return;
  // The field can only take the focus once its tray is on screen.
  flushSync(openTrayForField);
  field.focus();
}
