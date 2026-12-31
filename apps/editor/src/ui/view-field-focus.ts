/** The id of the header's view number field. */
export const VIEW_FIELD_ID = "view-field";

/** Does nothing while the field is hidden (see .polygon-buttons in index.css). */
export function focusViewField() {
  document.getElementById(VIEW_FIELD_ID)?.focus();
}
