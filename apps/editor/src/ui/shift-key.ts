/**
 * Reports Shift going down or up anywhere in the window, so a tool can react
 * without the pointer moving. Losing window focus counts as a release, since
 * the keyup goes elsewhere. Returns a function that stops listening.
 */
export function listenForShift(onChange: (down: boolean) => void): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Shift" && !event.repeat) onChange(true);
  };
  const onKeyUp = (event: KeyboardEvent) => {
    // With both Shift keys down, releasing one leaves Shift held.
    if (event.key === "Shift" && !event.shiftKey) onChange(false);
  };
  const onBlur = () => onChange(false);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  return () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
  };
}
