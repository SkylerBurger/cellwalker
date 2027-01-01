import { clamp } from "@panelwalker/geometry";

/** How the reader wants every comic to play. */
export interface ReadingSettings {
  /** "system" follows the device's reduced-motion setting. */
  motion: "system" | "on" | "off";
  /** Whether moves between cells take `stepMs`, not the comic's own times. */
  ownSpeed: boolean;
  /** In ms. Kept while `ownSpeed` is off. */
  stepMs: number;
  margins: boolean;
}

export const READING_KEY = "panelwalker-viewer:reading";
/** The limit in index.html. */
export const MAX_STEP_MS = 5000;

/** `ms` within the limits, or `fallback` if not a number. */
export function toStepMs(ms: unknown, fallback: number): number {
  return Number.isFinite(ms) ? clamp(ms as number, 0, MAX_STEP_MS) : fallback;
}

/** The saved settings; what is missing or damaged gets its default. */
export function loadReading(storage: Storage | null): ReadingSettings {
  let saved: Partial<ReadingSettings> | null = null;
  try {
    saved = JSON.parse(storage?.getItem(READING_KEY) ?? "null");
  } catch {
    // Storage is blocked, or this is not JSON.
  }
  const { motion, ownSpeed, stepMs, margins } = saved ?? {};
  return {
    motion: motion === "on" || motion === "off" ? motion : "system",
    ownSpeed: ownSpeed === true,
    stepMs: toStepMs(stepMs, 500),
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
