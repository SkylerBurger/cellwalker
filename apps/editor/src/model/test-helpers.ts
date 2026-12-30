import {
  FORMAT_ID,
  FORMAT_VERSION,
  WritableWalkthroughSchema,
  type Cell,
  type Page,
  type View,
  type Walkthrough,
} from "@panelwalker/format";
import { expect } from "vitest";

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

export const page = (file: string, width: number, height: number): Page => ({
  file,
  width,
  height,
});

/** Scaled width 0.5. */
export const narrow = (file: string) => page(file, 100, 200);
/** Scaled width 1. */
export const square = (file: string) => page(file, 200, 200);
/** Scaled width 1.5 (wide). */
export const wide = (file: string) => page(file, 300, 200);

export const rect = (
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Record<string, unknown> = {},
): Cell => ({ shape: { type: "rect", x, y, w, h }, ...extra });

export const view = (
  pages: string[],
  cells: Cell[] = [],
  extra: Record<string, unknown> = {},
): View => ({ pages, cells, ...extra });

export const makeDoc = (
  pages: Page[],
  views: View[],
  extra: Record<string, unknown> = {},
): Walkthrough => ({
  format: FORMAT_ID,
  version: FORMAT_VERSION,
  pages,
  views,
  ...extra,
});

/** Rounds every number so float noise from offset arithmetic is ignored. */
export function rounded<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_k, v: unknown) =>
      typeof v === "number" ? Math.round(v * 1e9) / 1e9 : v,
    ),
  ) as T;
}

export function expectValid(doc: Walkthrough): void {
  const result = WritableWalkthroughSchema.safeParse(doc);
  expect(result.error?.issues ?? []).toEqual([]);
}

export const files = (doc: Walkthrough): string[][] =>
  doc.views.map((v) => v.pages);
