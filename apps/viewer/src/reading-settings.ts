/** How the reader wants every comic to play. */
export interface ReadingSettings {
  /** "system" follows the device's reduced-motion setting. */
  motion: "system" | "on" | "off";
  /** Multiplies the comic's own pace between cells. */
  speed: number;
  margins: boolean;
}

export const READING_KEY = "panelwalker-viewer:reading";
/** The choices in index.html. */
export const SPEEDS = [0.5, 1, 1.5, 2, 3];

/** The saved settings; what is missing or damaged gets its default. */
export function loadReading(storage: Storage | null): ReadingSettings {
  let saved: Partial<ReadingSettings> | null = null;
  try {
    saved = JSON.parse(storage?.getItem(READING_KEY) ?? "null");
  } catch {
    // Storage is blocked, or this is not JSON.
  }
  const { motion, speed, margins } = saved ?? {};
  return {
    motion: motion === "on" || motion === "off" ? motion : "system",
    speed: SPEEDS.includes(speed!) ? speed! : 1,
    margins: margins !== false,
  };
}

export function saveReading(
  storage: Storage | null,
  settings: ReadingSettings,
): void {
  try {
    storage?.setItem(READING_KEY, JSON.stringify(settings));
  } catch {
    // Quota exceeded or storage disabled: the choice lasts until reload.
  }
}
