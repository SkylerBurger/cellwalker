/** The id of the header's page number field. */
export const PAGE_FIELD_ID = "page-field";

/** Does nothing while the field is hidden (see .polygon-buttons in index.css). */
export function focusPageField() {
  document.getElementById(PAGE_FIELD_ID)?.focus();
}
