import { createFullscreen } from "@panelwalker/player";
import { useSyncExternalStore } from "react";

/** The page's fullscreen. Esc stays with the editor where the browser can. */
export const fullscreen = createFullscreen({ lockEscape: true });

/** Whether the page is fullscreen, however it got there. */
export const useFullscreenActive = () =>
  useSyncExternalStore(fullscreen.subscribe, fullscreen.isActive);
