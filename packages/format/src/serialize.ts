import type { Walkthrough } from "./schema.js";
import { WritableWalkthroughSchema } from "./writable-schema.js";

// Serializer for walkthrough.json (spec §2.4, §10).
//
// Output is stable and readable: 2-space indentation, known keys in a fixed
// order, every other key after them in its original order, one `[x, y]` point
// per line, a view's `pages` on one line, one trailing newline, no BOM. Saving the same data twice gives
// byte-identical text.

type Obj = Record<string, unknown>;

/** Known keys per object kind, in output order. Other keys follow, unsorted. */
const KEY_ORDER = {
  walkthrough: [
    "format",
    "version",
    "readingDirection",
    "defaults",
    "pages",
    "views",
  ],
  defaults: ["background", "transitionMs", "showFullPage"],
  page: ["file", "width", "height", "sha256"],
  view: ["id", "pages", "showFullPage", "background", "transitionMs", "cells"],
  cell: ["id", "shape", "background", "transitionMs"],
  bounds: ["x", "y", "w", "h"],
  shape: {
    rect: ["type", "x", "y", "w", "h", "bounds"],
    polygon: ["type", "points", "bounds"],
    full: ["type", "bounds"],
    unknown: ["type", "bounds"],
  },
} as const;

/** Text printed verbatim on one line: a polygon point or a view's pages. */
class Inline {
  constructor(readonly text: string) {}
}

/** `["a.jpg", "b.jpg"]`, with every name escaped by `JSON.stringify`. */
const inlineStrings = (items: string[]): Inline =>
  new Inline(`[${items.map((s) => JSON.stringify(s)).join(", ")}]`);

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A shallow copy with `known` keys first (if present), then the rest. */
function ordered(
  source: Obj,
  known: readonly string[],
  overrides: Obj = {},
): Obj {
  const result: Obj = {};
  const put = (key: string) => {
    const value = key in overrides ? overrides[key] : source[key];
    if (value !== undefined) result[key] = value;
  };
  for (const key of known) if (key in source) put(key);
  for (const key of Object.keys(source)) if (!known.includes(key)) put(key);
  return result;
}

const orderBounds = (value: unknown): unknown =>
  isObject(value) ? ordered(value, KEY_ORDER.bounds) : value;

function orderShape(shape: Obj): Obj {
  const type = shape.type;
  const known =
    type === "rect" || type === "polygon" || type === "full"
      ? KEY_ORDER.shape[type]
      : KEY_ORDER.shape.unknown;
  const overrides: Obj = {};
  if ("bounds" in shape) overrides.bounds = orderBounds(shape.bounds);
  if (type === "polygon" && Array.isArray(shape.points)) {
    overrides.points = shape.points.map(
      (p: number[]) => new Inline(`[${String(p[0])}, ${String(p[1])}]`),
    );
  }
  return ordered(shape, known, overrides);
}

const orderCell = (cell: Obj): Obj =>
  ordered(cell, KEY_ORDER.cell, { shape: orderShape(cell.shape as Obj) });

function orderView(view: Obj): Obj {
  const overrides: Obj = { cells: (view.cells as Obj[]).map(orderCell) };
  if (Array.isArray(view.pages)) {
    overrides.pages = inlineStrings(view.pages as string[]);
  }
  return ordered(view, KEY_ORDER.view, overrides);
}

function orderWalkthrough(doc: Obj): Obj {
  const overrides: Obj = {
    pages: (doc.pages as Obj[]).map((p) => ordered(p, KEY_ORDER.page)),
    views: (doc.views as Obj[]).map(orderView),
  };
  if (isObject(doc.defaults)) {
    overrides.defaults = ordered(doc.defaults, KEY_ORDER.defaults);
  }
  return ordered(doc, KEY_ORDER.walkthrough, overrides);
}

/**
 * Pretty-printer matching `JSON.stringify(value, null, 2)` (including
 * skipping `undefined` object members), except that `Inline` values are
 * written verbatim. Everything that is not an array or plain object, and so
 * every leaf, is delegated to `JSON.stringify`.
 */
function print(value: unknown, depth: number): string {
  if (value instanceof Inline) return value.text;
  const pad = "  ".repeat(depth + 1);
  const end = "  ".repeat(depth);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const items = value.map((item) => pad + (print(item, depth + 1) ?? "null"));
    return `[\n${items.join(",\n")}\n${end}]`;
  }
  if (isObject(value) && typeof (value as Obj).toJSON !== "function") {
    const members = Object.entries(value)
      .filter(([, v]) => v !== undefined && typeof v !== "function")
      .map(([k, v]) => `${pad}${JSON.stringify(k)}: ${print(v, depth + 1)}`);
    return members.length === 0 ? "{}" : `{\n${members.join(",\n")}\n${end}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * Serialize a walkthrough to the text of walkthrough.json.
 *
 * The input is validated with `WritableWalkthroughSchema` first (the schema
 * plus view pages listed in `pages`, unique page files and unique ids) and an
 * invalid value throws a `TypeError` listing the problems, so an editor can
 * never write an invalid file. The input is not modified. Unknown and `x-` fields are kept
 * untouched and written after the known ones.
 */
export function serializeWalkthrough(walkthrough: Walkthrough): string {
  const checked = WritableWalkthroughSchema.safeParse(walkthrough);
  if (!checked.success) {
    const details = checked.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new TypeError(`Cannot serialize an invalid walkthrough: ${details}`);
  }
  return `${print(orderWalkthrough(checked.data), 0)}\n`;
}
