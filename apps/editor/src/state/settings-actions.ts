import {
  setBookSetting,
  setViewSetting,
  type SettingKey,
  type SettingValues,
} from "../model/index.js";
import type { EditorStore } from "./editor-store.js";

// Dispatch of settings edits. The edit is computed from the store's current
// walkthrough at call time, so it can never be stale. The selected view and
// cell stay as they are.

/** Sets or clears (`undefined`) a book-wide default. */
export function changeBookSetting<K extends SettingKey>(
  store: EditorStore,
  key: K,
  value: SettingValues[K] | undefined,
): void {
  const { walkthrough, applyEdit } = store.getState();
  if (!walkthrough) return;
  applyEdit(setBookSetting(walkthrough, key, value), {
    coalesce: `book:${key}`,
  });
}

/** Sets or clears (`undefined`, inherit) a setting of one view. */
export function changeViewSetting<K extends SettingKey>(
  store: EditorStore,
  viewIndex: number,
  key: K,
  value: SettingValues[K] | undefined,
): void {
  const { walkthrough, applyEdit } = store.getState();
  if (!walkthrough || viewIndex >= walkthrough.views.length) return;
  // The view's id is stable; the index is only the fallback for an id-less view.
  const viewId = walkthrough.views[viewIndex]!.id ?? `#${viewIndex}`;
  applyEdit(setViewSetting(walkthrough, viewIndex, key, value), {
    coalesce: `view:${viewId}:${key}`,
  });
}

export type ParsedTransition =
  { ok: true; value: number } | { ok: false; message: string };

/** Reads the transition-speed field: a whole number of ms, 0 or more. */
export function parseTransitionMs(text: string): ParsedTransition {
  const t = text.trim();
  if (t === "")
    return { ok: false, message: "Enter a number of milliseconds." };
  if (!/^\d+$/.test(t)) {
    return { ok: false, message: "Enter a whole number, 0 or more." };
  }
  const value = Number(t);
  if (!Number.isSafeInteger(value)) {
    return { ok: false, message: "That number is too large." };
  }
  return { ok: true, value };
}
