import {
  HexColorSchema,
  ShowFullPageSchema,
  TransitionMsSchema,
  type Defaults,
  type View,
  type Walkthrough,
} from "@panelwalker/format";
import type { EditResult } from "./types.js";
import { asSameView } from "./view-identity.js";

// Pure, immutable edits of the book-level (`defaults`) and view-level display
// settings. The cascade is cell, view, book, built-in default; cell-level
// values are never touched here. Reading the effective value is
// `effectiveSettings` in remap.ts.
//
// A value equal to the built-in default is STORED, not removed: the author
// asked for it explicitly, and a later change of the built-in default must
// not silently change their book. Only `undefined` removes a setting.

export type SettingKey = "background" | "transitionMs" | "showFullPage";

export interface SettingValues {
  background: string;
  transitionMs: number;
  showFullPage: "none" | "before" | "after" | "both";
}

const SCHEMAS = {
  background: HexColorSchema,
  transitionMs: TransitionMsSchema,
  showFullPage: ShowFullPageSchema,
} as const;

/** Whether `value` is one the schema accepts for `key` at book or view level. */
export function isValidSetting(key: SettingKey, value: unknown): boolean {
  return SCHEMAS[key].safeParse(value).success;
}

function check(key: SettingKey, value: unknown): void {
  if (value !== undefined && !isValidSetting(key, value)) {
    throw new RangeError(`invalid ${key}: ${String(value)}`);
  }
}

const unchanged = (walkthrough: Walkthrough): EditResult => ({
  walkthrough,
  removedCells: 0,
  droppedSettings: 0,
});

/**
 * Sets (or, with `undefined`, removes) a book-wide default. An emptied
 * `defaults` object is dropped unless it carries other (unknown) fields.
 * Throws RangeError for a value the schema rejects.
 */
export function setBookSetting<K extends SettingKey>(
  doc: Walkthrough,
  key: K,
  value: SettingValues[K] | undefined,
): EditResult {
  check(key, value);
  const current = doc.defaults?.[key];
  if (current === value) return unchanged(doc);

  const defaults: Defaults = { ...doc.defaults };
  if (value === undefined) delete defaults[key];
  else (defaults as Record<string, unknown>)[key] = value;

  const walkthrough: Walkthrough = { ...doc, defaults };
  if (Object.keys(defaults).length === 0) delete walkthrough.defaults;
  return unchanged(walkthrough);
}

/**
 * Sets a view's override of a book default, or removes it (inherit) with
 * `undefined`. Other views and all cells stay the same objects, and the view
 * keeps its `viewIdentity`. Throws RangeError for a bad index or a value the
 * schema rejects.
 */
export function setViewSetting<K extends SettingKey>(
  doc: Walkthrough,
  viewIndex: number,
  key: K,
  value: SettingValues[K] | undefined,
): EditResult {
  if (
    !Number.isInteger(viewIndex) ||
    viewIndex < 0 ||
    viewIndex >= doc.views.length
  ) {
    throw new RangeError(`view ${viewIndex} does not exist`);
  }
  check(key, value);
  const view = doc.views[viewIndex]!;
  if (view[key] === value) return unchanged(doc);

  const next: View = { ...view };
  if (value === undefined) delete next[key];
  else (next as Record<string, unknown>)[key] = value;
  return unchanged({
    ...doc,
    views: doc.views.map((v, i) => (i === viewIndex ? asSameView(v, next) : v)),
  });
}
