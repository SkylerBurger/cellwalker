import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

/**
 * The button bar's tray. It starts closed every time, so it is not saved with
 * the preferences.
 */
interface TrayState {
  open: boolean;
  /**
   * Set while the tray is only open so that the view number field can be typed
   * in. It then closes again when the field is left.
   */
  forField: boolean;
}

const trayStore = createStore<TrayState>(() => ({
  open: false,
  forField: false,
}));

export const getTray = () => trayStore.getState();

/** The More buttons button: what the user opens stays open. */
export function toggleTray() {
  trayStore.setState({ open: !getTray().open, forField: false });
}

/** Opens the tray for the view number field, if it is not open already. */
export function openTrayForField() {
  if (!getTray().open) trayStore.setState({ open: true, forField: true });
}

/** The focus has left the tray: close it if it was only open for the field. */
export function leaveTray() {
  if (getTray().forField) trayStore.setState({ open: false, forField: false });
}

/** The user has moved on to More buttons, so the tray is theirs to close. */
export function keepTray() {
  trayStore.setState({ forField: false });
}

export const useTrayOpen = () => useStore(trayStore, (s) => s.open);

/**
 * What shows under the bar's main row. A polygon being drawn takes the tray's
 * place, and the tray is back when the draft ends.
 */
export function secondRow(
  drawing: boolean,
  trayOpen: boolean,
): "polygon" | "tray" | null {
  if (drawing) return "polygon";
  return trayOpen ? "tray" : null;
}
