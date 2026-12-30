import type * as z from "zod/mini";
import { FORMAT_ID, FORMAT_VERSION, LEGACY_FORMAT_ID } from "./constants.js";
import {
  BoundsSchema,
  FullShapeSchema,
  HexColorSchema,
  PageSchema,
  PolygonShapeSchema,
  RectShapeSchema,
  ShowFullPageSchema,
  TransitionMsSchema,
  UnknownShapeSchema,
  ReadingDirectionSchema,
  ViewSchema,
  WalkthroughSchema,
  type Walkthrough,
} from "./schema.js";

// Lenient parser for walkthrough.json (spec §9.2, §10).
//
// The file is not validated as one unit, because one bad view must not make
// the whole walkthrough unusable. Instead the envelope is checked first
// (fatal problems), then pages, views and cells are checked one by one. What
// cannot be used is dropped with an `error` issue; what is kept but looks
// wrong gets a `warning`. The cleaned document is finally validated with
// `WalkthroughSchema`, so the returned value is guaranteed to satisfy it.

export const SUPPORTED_MAJOR = Number(FORMAT_VERSION.split(".")[0]);

// Issue codes by outcome. Each code has one meaning.
// - fatal (`ok: false`): invalid_json, not_object, wrong_format,
//   missing_field, invalid_type, invalid_version, unsupported_version,
//   invalid_document
// - error, the item is dropped or ignored: bom, page_skipped, view_skipped,
//   cell_skipped, setting_dropped, hash_dropped, id_dropped, bounds_dropped
// - warning, everything is kept: duplicate_file, duplicate_id,
//   repeated_first_point, unreferenced_page
export type IssueCode =
  | "invalid_json"
  | "bom"
  | "not_object"
  | "wrong_format"
  | "missing_field"
  | "invalid_type"
  | "invalid_version"
  | "unsupported_version"
  | "invalid_document"
  | "page_skipped"
  | "view_skipped"
  | "cell_skipped"
  | "setting_dropped"
  | "hash_dropped"
  | "id_dropped"
  | "bounds_dropped"
  | "duplicate_file"
  | "duplicate_id"
  | "repeated_first_point"
  | "unreferenced_page";

export type IssueSeverity = "error" | "warning";

export interface Issue {
  severity: IssueSeverity;
  /** Absolute path from the document root, e.g. `["views", 1, "cells", 0]`. */
  path: (string | number)[];
  message: string;
  code: IssueCode;
}

export type ParseResult =
  | { ok: true; walkthrough: Walkthrough; issues: Issue[] }
  | { ok: false; issues: Issue[] };

type Path = (string | number)[];
type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const without = (obj: Obj, key: string): Obj => {
  const copy = { ...obj };
  delete copy[key];
  return copy;
};

const toPath = (zodPath: PropertyKey[]): Path =>
  zodPath.map((p) => (typeof p === "symbol" ? String(p) : p));

const describePath = (path: Path): string =>
  path.length === 0 ? "the document" : path.join(".");

const describeValue = (value: unknown): string => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value === "object" ? "an object" : typeof value;
};

class Collector {
  readonly issues: Issue[] = [];

  add(
    severity: IssueSeverity,
    code: IssueCode,
    path: Path,
    message: string,
  ): void {
    this.issues.push({ severity, code, path, message });
  }

  /** Report every Zod issue, with its path prefixed by `base`. */
  addZod(
    severity: IssueSeverity,
    code: IssueCode,
    base: Path,
    error: z.core.$ZodError,
    suffix = "",
  ): void {
    for (const issue of error.issues) {
      const path = [...base, ...toPath(issue.path)];
      this.add(
        severity,
        code,
        path,
        `${describePath(path)}: ${issue.message}${suffix}`,
      );
    }
  }
}

/**
 * Check each listed setting of `source` on its own. A value that does not
 * validate is left out of the result (as if absent, spec §8) and reported.
 * Every other key, known or not, is copied unchanged.
 */
function cleanSettings(
  source: Obj,
  schemas: Record<string, z.ZodMiniType>,
  base: Path,
  out: Collector,
): Obj {
  const result: Obj = { ...source };
  for (const [key, schema] of Object.entries(schemas)) {
    if (!(key in source)) continue;
    const parsed = schema.safeParse(source[key]);
    if (parsed.success) continue;
    delete result[key];
    const path = [...base, key];
    const reason = parsed.error.issues[0]?.message ?? "invalid value";
    out.add(
      "error",
      "setting_dropped",
      path,
      `${describePath(path)}: ${reason}; the value is ignored`,
    );
  }
  return result;
}

/** Ids of views and cells share one namespace: "unique within the file". */
class IdRegistry {
  private readonly seen = new Map<string, Path>();

  register(item: Obj, path: Path, out: Collector): void {
    if (typeof item.id !== "string") return;
    const first = this.seen.get(item.id);
    if (first === undefined) {
      this.seen.set(item.id, path);
      return;
    }
    out.add(
      "warning",
      "duplicate_id",
      [...path, "id"],
      `${describePath([...path, "id"])}: id "${item.id}" is already used at ${describePath(first)}`,
    );
  }
}

/** Drop an `id` that is present but not a string. */
function cleanId(source: Obj, base: Path, out: Collector): Obj {
  if (!("id" in source) || typeof source.id === "string") return source;
  const rest = without(source, "id");
  const path = [...base, "id"];
  out.add(
    "error",
    "id_dropped",
    path,
    `${describePath(path)}: expected a string, got ${describeValue(source.id)}; the id is ignored`,
  );
  return rest;
}

function parseVersion(
  version: string,
): { major: number; minor: number } | null {
  const match = /^([0-9]+)\.([0-9]+)$/.exec(version);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function checkEnvelope(doc: Obj, out: Collector): boolean {
  if (doc.format !== FORMAT_ID && doc.format !== LEGACY_FORMAT_ID) {
    out.add(
      "error",
      "wrong_format",
      ["format"],
      `format: expected "${FORMAT_ID}", got ${JSON.stringify(doc.format)}`,
    );
    return false;
  }

  const required: [string, (v: unknown) => boolean, string][] = [
    ["version", (v) => typeof v === "string", "a string"],
    ["pages", Array.isArray, "an array"],
    ["views", Array.isArray, "an array"],
  ];
  let ok = true;
  for (const [key, test, expected] of required) {
    if (!(key in doc)) {
      out.add(
        "error",
        "missing_field",
        [key],
        `${key}: required field is missing`,
      );
      ok = false;
    } else if (!test(doc[key])) {
      out.add(
        "error",
        "invalid_type",
        [key],
        `${key}: expected ${expected}, got ${describeValue(doc[key])}`,
      );
      ok = false;
    }
  }
  if (!ok) return false;

  const version = doc.version as string;
  const parsed = parseVersion(version);
  if (!parsed) {
    out.add(
      "error",
      "invalid_version",
      ["version"],
      `version: expected "<major>.<minor>", got ${JSON.stringify(version)}`,
    );
    return false;
  }
  if (parsed.major > SUPPORTED_MAJOR) {
    out.add(
      "error",
      "unsupported_version",
      ["version"],
      `version: ${version} is newer than the supported major version ${SUPPORTED_MAJOR}; update the app`,
    );
    return false;
  }
  return true;
}

interface KeptPage {
  /** Index in the original `pages` array, for issue paths. */
  index: number;
  data: Obj;
}

function cleanPages(pages: unknown[], out: Collector): KeptPage[] {
  const kept: KeptPage[] = [];
  pages.forEach((entry, index) => {
    // A bad optional hash only loses the hash. If the page is dropped anyway,
    // the hash issue is discarded: it would be noise next to `page_skipped`.
    const hashIssues = new Collector();
    let candidate = entry;
    if (isObject(entry) && "sha256" in entry) {
      const hash = PageSchema.shape.sha256.safeParse(entry.sha256);
      if (!hash.success) {
        candidate = without(entry, "sha256");
        const path = ["pages", index, "sha256"];
        hashIssues.add(
          "error",
          "hash_dropped",
          path,
          `${describePath(path)}: expected 64 lowercase hex digits; the hash is ignored`,
        );
      }
    }
    const parsed = PageSchema.safeParse(candidate);
    if (!parsed.success) {
      out.addZod(
        "error",
        "page_skipped",
        ["pages", index],
        parsed.error,
        "; the page is dropped",
      );
      return;
    }
    out.issues.push(...hashIssues.issues);
    kept.push({ index, data: parsed.data });
  });

  const seen = new Map<string, number>();
  for (const { index, data } of kept) {
    const file = data.file as string;
    const first = seen.get(file);
    if (first === undefined) {
      seen.set(file, index);
    } else {
      out.add(
        "warning",
        "duplicate_file",
        ["pages", index, "file"],
        `pages.${index}.file: "${file}" is already listed at pages.${first}`,
      );
    }
  }
  return kept;
}

const isFirstPointRepeated = (points: number[][]): boolean => {
  const first = points[0];
  const last = points[points.length - 1];
  return (
    points.length > 1 &&
    first !== undefined &&
    last !== undefined &&
    first[0] === last[0] &&
    first[1] === last[1]
  );
};

/** Returns the cleaned shape, or null if the cell must be skipped. */
function cleanShape(raw: unknown, path: Path, out: Collector): Obj | null {
  if (raw === undefined) {
    out.add(
      "error",
      "cell_skipped",
      path,
      `${describePath(path)}: required field is missing; the cell is skipped`,
    );
    return null;
  }
  if (!isObject(raw)) {
    out.add(
      "error",
      "cell_skipped",
      path,
      `${describePath(path)}: expected an object, got ${describeValue(raw)}; the cell is skipped`,
    );
    return null;
  }
  if (typeof raw.type !== "string") {
    const typePath = [...path, "type"];
    out.add(
      "error",
      "cell_skipped",
      typePath,
      raw.type === undefined
        ? `${describePath(typePath)}: required field is missing; the cell is skipped`
        : `${describePath(typePath)}: expected a string, got ${describeValue(raw.type)}; the cell is skipped`,
    );
    return null;
  }

  // An invalid `bounds` on a known shape is optional data: drop it and keep
  // the shape, which readers compute the bounds for themselves (§6.4).
  let shape: Obj = raw;
  const known =
    raw.type === "rect" || raw.type === "polygon" || raw.type === "full";
  if (known && "bounds" in raw) {
    const bounds = BoundsSchema.safeParse(raw.bounds);
    if (!bounds.success) {
      const rest = without(raw, "bounds");
      shape = rest;
      out.addZod(
        "error",
        "bounds_dropped",
        [...path, "bounds"],
        bounds.error,
        "; bounds are ignored",
      );
    }
  }

  const schema =
    shape.type === "rect"
      ? RectShapeSchema
      : shape.type === "polygon"
        ? PolygonShapeSchema
        : shape.type === "full"
          ? FullShapeSchema
          : UnknownShapeSchema;
  const parsed = schema.safeParse(shape);
  if (!parsed.success) {
    out.addZod(
      "error",
      "cell_skipped",
      path,
      parsed.error,
      "; the cell is skipped",
    );
    return null;
  }
  const data: Obj = parsed.data;
  if (
    shape.type === "polygon" &&
    Array.isArray(data.points) &&
    isFirstPointRepeated(data.points as number[][])
  ) {
    out.add(
      "warning",
      "repeated_first_point",
      [...path, "points"],
      `${describePath([...path, "points"])}: the last point repeats the first; polygons are closed implicitly`,
    );
  }
  return data;
}

function cleanCells(
  cells: unknown[],
  base: Path,
  ids: IdRegistry,
  out: Collector,
): Obj[] {
  const kept: Obj[] = [];
  cells.forEach((raw, index) => {
    const path = [...base, index];
    if (!isObject(raw)) {
      out.add(
        "error",
        "cell_skipped",
        path,
        `${describePath(path)}: expected an object, got ${describeValue(raw)}; the cell is skipped`,
      );
      return;
    }
    const shape = cleanShape(raw.shape, [...path, "shape"], out);
    if (!shape) return;
    let cell = cleanId({ ...raw, shape }, path, out);
    cell = cleanSettings(
      cell,
      { background: HexColorSchema, transitionMs: TransitionMsSchema },
      path,
      out,
    );
    ids.register(cell, path, out);
    kept.push(cell);
  });
  return kept;
}

function cleanViews(
  views: unknown[],
  pageFiles: Set<string>,
  usedFiles: Set<string>,
  ids: IdRegistry,
  out: Collector,
): Obj[] {
  const kept: Obj[] = [];
  views.forEach((raw, index) => {
    const path: Path = ["views", index];
    const skip = (sub: Path, severityCode: IssueCode, message: string) =>
      out.add(
        "error",
        severityCode,
        [...path, ...sub],
        `${describePath([...path, ...sub])}: ${message}; the view is skipped`,
      );

    if (!isObject(raw)) {
      skip([], "view_skipped", `expected an object, got ${describeValue(raw)}`);
      return;
    }

    if (!("pages" in raw)) {
      skip(["pages"], "view_skipped", "required field is missing");
      return;
    }
    const pagesResult = ViewSchema.shape.pages.safeParse(raw.pages);
    if (!pagesResult.success) {
      for (const issue of pagesResult.error.issues) {
        skip(["pages", ...toPath(issue.path)], "view_skipped", issue.message);
      }
      return;
    }
    const unknownPages = pagesResult.data
      .map((file, i) => [file, i] as const)
      .filter(([file]) => !pageFiles.has(file));
    if (unknownPages.length > 0) {
      for (const [file, i] of unknownPages) {
        skip(
          ["pages", i],
          "view_skipped",
          `page "${file}" is not listed in pages`,
        );
      }
      return;
    }

    if (!Array.isArray(raw.cells)) {
      skip(
        ["cells"],
        "view_skipped",
        "cells" in raw
          ? `expected an array, got ${describeValue(raw.cells)}`
          : "required field is missing",
      );
      return;
    }

    let view = cleanId(raw, path, out);
    view = cleanSettings(
      view,
      {
        showFullPage: ShowFullPageSchema,
        background: HexColorSchema,
        transitionMs: TransitionMsSchema,
      },
      path,
      out,
    );
    for (const file of pagesResult.data) usedFiles.add(file);
    ids.register(view, path, out);
    view = {
      ...view,
      cells: cleanCells(raw.cells, [...path, "cells"], ids, out),
    };
    kept.push(view);
  });
  return kept;
}

/**
 * Parse walkthrough.json leniently. `input` is either the file text or an
 * already parsed JSON value. The input is never modified.
 *
 * A leading byte-order mark is reported as an `error` issue (spec §2.4) but
 * the text is still parsed, so `ok` can be true while `issues` holds errors.
 * Editors should treat any `error` issue as blocking; viewers can play
 * whatever is returned.
 */
export function parseWalkthrough(input: string | unknown): ParseResult {
  const out = new Collector();

  let value: unknown = input;
  if (typeof input === "string") {
    let text = input;
    if (text.startsWith("\uFEFF")) {
      text = text.slice(1);
      out.add(
        "error",
        "bom",
        [],
        "the file starts with a byte-order mark, which is not allowed",
      );
    }
    try {
      value = JSON.parse(text);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      out.add(
        "error",
        "invalid_json",
        [],
        `the file is not valid JSON: ${reason}`,
      );
      return { ok: false, issues: out.issues };
    }
  }

  if (!isObject(value)) {
    out.add(
      "error",
      "not_object",
      [],
      `expected a JSON object, got ${describeValue(value)}`,
    );
    return { ok: false, issues: out.issues };
  }
  if (!checkEnvelope(value, out)) return { ok: false, issues: out.issues };

  // checkEnvelope guarantees these are arrays.
  const rawPages = value.pages as unknown[];
  const rawViews = value.views as unknown[];

  let doc: Obj = cleanSettings(
    value,
    { readingDirection: ReadingDirectionSchema },
    [],
    out,
  );

  if ("defaults" in doc) {
    if (isObject(doc.defaults)) {
      doc.defaults = cleanSettings(
        doc.defaults,
        {
          background: HexColorSchema,
          transitionMs: TransitionMsSchema,
          showFullPage: ShowFullPageSchema,
        },
        ["defaults"],
        out,
      );
    } else {
      out.add(
        "error",
        "setting_dropped",
        ["defaults"],
        `defaults: expected an object, got ${describeValue(doc.defaults)}; the value is ignored`,
      );
      const rest = without(doc, "defaults");
      doc = rest;
    }
  }

  const pages = cleanPages(rawPages, out);
  const usedFiles = new Set<string>();
  const views = cleanViews(
    rawViews,
    new Set(pages.map((p) => p.data.file as string)),
    usedFiles,
    new IdRegistry(),
    out,
  );

  const warned = new Set<string>();
  for (const { index, data } of pages) {
    const file = data.file as string;
    if (usedFiles.has(file) || warned.has(file)) continue;
    warned.add(file);
    out.add(
      "warning",
      "unreferenced_page",
      ["pages", index],
      `pages.${index}: "${file}" is not used by any view and will not be shown`,
    );
  }

  const cleaned = {
    ...doc,
    format: FORMAT_ID, // a file with the legacy name gets the current one
    pages: pages.map((p) => p.data),
    views,
  };
  const checked = WalkthroughSchema.safeParse(cleaned);
  if (!checked.success) {
    // Unreachable unless the passes above disagree with the schema.
    out.addZod("error", "invalid_document", [], checked.error);
    return { ok: false, issues: out.issues };
  }
  return { ok: true, walkthrough: checked.data, issues: out.issues };
}
