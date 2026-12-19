import { z } from "zod";

// Zod schemas for walkthrough.json (spec: docs/walkthrough-format.md, v0.1).
//
// Naming: every schema is `<Name>Schema`, and the inferred type is `<Name>`.
//
// These schemas describe the "ideal" valid file. Every object is a loose
// object so unknown fields and `x-` extension fields survive (spec §10).
// There are no transforms or `.catch()`, so `z.toJSONSchema` works. Lenient
// per-item parsing is handled in code. Cross-reference rules (view pages
// exist in `pages`, unique ids and files) are not in `WalkthroughSchema`,
// which the lenient reader validates against; they live in
// `WritableWalkthroughSchema`, which the writer uses.

export const HexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .meta({
    id: "HexColor",
    description: 'Color as "#RRGGBB", case-insensitive.',
  });
export type HexColor = z.infer<typeof HexColorSchema>;

export const TransitionMsSchema = z.int().nonnegative().meta({
  id: "TransitionMs",
  description: "Transition duration in milliseconds. 0 is an instant cut.",
});
export type TransitionMs = z.infer<typeof TransitionMsSchema>;

export const ShowFullPageSchema = z
  .enum(["none", "before", "after", "both"])
  .meta({
    id: "ShowFullPage",
    description:
      "Whether to show the whole view before and/or after its cells.",
  });
export type ShowFullPage = z.infer<typeof ShowFullPageSchema>;

export const ReadingDirectionSchema = z.enum(["ltr", "rtl"]).meta({
  id: "ReadingDirection",
  description: "Left to right (default) or right to left.",
});
export type ReadingDirection = z.infer<typeof ReadingDirectionSchema>;

export const DefaultsSchema = z
  .looseObject({
    background: HexColorSchema.optional(),
    transitionMs: TransitionMsSchema.optional(),
    showFullPage: ShowFullPageSchema.optional(),
  })
  .meta({ id: "Defaults", description: "Book-wide settings." });
export type Defaults = z.infer<typeof DefaultsSchema>;

export const PageSchema = z
  .looseObject({
    file: z
      .string()
      .min(1)
      .describe("Path of the image entry inside the archive. Case-sensitive."),
    width: z.int().positive().describe("Image width in pixels."),
    height: z.int().positive().describe("Image height in pixels."),
    sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional()
      .describe("Lowercase hex SHA-256 of the entry's uncompressed bytes."),
  })
  .meta({
    id: "Page",
    description: "Fingerprint of one page image in the archive.",
  });
export type Page = z.infer<typeof PageSchema>;

export const BoundsSchema = z
  .looseObject({
    x: z.number(),
    y: z.number(),
    w: z.number().positive(),
    h: z.number().positive(),
  })
  .meta({
    id: "Bounds",
    description: "Axis-aligned bounding box in view space.",
  });
export type Bounds = z.infer<typeof BoundsSchema>;

export const RectShapeSchema = z
  .looseObject({
    type: z.literal("rect"),
    x: z.number(),
    y: z.number(),
    w: z.number().positive(),
    h: z.number().positive(),
    bounds: BoundsSchema.optional(),
  })
  .meta({
    id: "RectShape",
    description: "Axis-aligned rectangle in view space.",
  });
export type RectShape = z.infer<typeof RectShapeSchema>;

export const PolygonShapeSchema = z
  .looseObject({
    type: z.literal("polygon"),
    points: z
      .array(z.tuple([z.number(), z.number()]))
      .min(3)
      .describe(
        "Vertices in order; closed implicitly. Do not repeat the first point.",
      ),
    bounds: BoundsSchema.optional(),
  })
  .meta({ id: "PolygonShape", description: "Simple polygon in view space." });
export type PolygonShape = z.infer<typeof PolygonShapeSchema>;

export const FullShapeSchema = z
  .looseObject({
    type: z.literal("full"),
    bounds: BoundsSchema.optional(),
  })
  .meta({ id: "FullShape", description: "The whole view." });
export type FullShape = z.infer<typeof FullShapeSchema>;

export const KnownShapeSchema = z
  .discriminatedUnion("type", [
    RectShapeSchema,
    PolygonShapeSchema,
    FullShapeSchema,
  ])
  .meta({ id: "KnownShape" });
export type KnownShape = z.infer<typeof KnownShapeSchema>;

// A shape type from a later format version. It must carry `bounds`, which a
// reader uses as a rectangular cell (spec §6.4). The negative lookahead
// excludes the known type names: otherwise a malformed `rect` that happens to
// have `bounds` would validate as an "unknown" shape instead of failing.
// (A catch-all `z.string()` cannot be a member of the discriminated union.)
export const UnknownShapeSchema = z
  .looseObject({
    type: z.string().regex(/^(?!(?:rect|polygon|full)$).+$/),
    bounds: BoundsSchema,
  })
  .meta({
    id: "UnknownShape",
    description: "A shape type from a later version; readers use its bounds.",
  });
export type UnknownShape = z.infer<typeof UnknownShapeSchema>;

export const ShapeSchema = z
  .union([KnownShapeSchema, UnknownShapeSchema])
  .meta({ id: "Shape" });
export type Shape = z.infer<typeof ShapeSchema>;

export const CellSchema = z
  .looseObject({
    id: z
      .string()
      .optional()
      .describe("Stable identifier, unique within the file."),
    shape: ShapeSchema,
    background: HexColorSchema.optional(),
    transitionMs: TransitionMsSchema.optional(),
  })
  .meta({
    id: "Cell",
    description: "One step of a view: a shape drawn on the view.",
  });
export type Cell = z.infer<typeof CellSchema>;

export const ViewSchema = z
  .looseObject({
    id: z
      .string()
      .optional()
      .describe("Stable identifier, unique within the file."),
    pages: z
      .array(z.string().min(1))
      .min(1)
      .max(2)
      .describe("One or two page files, in reading order."),
    cells: z
      .array(CellSchema)
      .describe("Cells in reading order. May be empty."),
    showFullPage: ShowFullPageSchema.optional(),
    background: HexColorSchema.optional(),
    transitionMs: TransitionMsSchema.optional(),
  })
  .meta({
    id: "View",
    description: "One page or a two-page spread, with its cells.",
  });
export type View = z.infer<typeof ViewSchema>;

export const WalkthroughSchema = z
  .looseObject({
    format: z.literal("cellwalker-walkthrough"),
    version: z
      .string()
      .regex(/^[0-9]+\.[0-9]+$/)
      .describe('Format version, "<major>.<minor>".'),
    readingDirection: ReadingDirectionSchema.optional(),
    defaults: DefaultsSchema.optional(),
    pages: z.array(PageSchema),
    views: z.array(ViewSchema),
  })
  .meta({
    title: "cellwalker walkthrough",
    description:
      "walkthrough.json: guides a comic reader through a CBZ one cell at a time.",
  });
export type Walkthrough = z.infer<typeof WalkthroughSchema>;

// Strict write-side rules. Kept out of `WalkthroughSchema` (the reader only
// warns about these) and out of the JSON Schema. Messages omit the path; the
// caller adds it. Ids of views and cells share one namespace, counted in
// document order like the reader (view, then its cells).
export const WritableWalkthroughSchema = WalkthroughSchema.superRefine(
  (doc, ctx) => {
    const files = new Map<string, number>();
    doc.pages.forEach((page, i) => {
      const first = files.get(page.file);
      if (first === undefined) {
        files.set(page.file, i);
        return;
      }
      ctx.addIssue({
        code: "custom",
        path: ["pages", i, "file"],
        message: `file "${page.file}" is already listed at pages.${first}`,
      });
    });

    const ids = new Map<string, string>();
    const checkId = (id: string | undefined, path: (string | number)[]) => {
      if (id === undefined) return;
      const first = ids.get(id);
      if (first === undefined) {
        ids.set(id, path.join("."));
        return;
      }
      ctx.addIssue({
        code: "custom",
        path: [...path, "id"],
        message: `id "${id}" is already used at ${first}`,
      });
    };

    doc.views.forEach((view, i) => {
      view.pages.forEach((file, j) => {
        if (files.has(file)) return;
        ctx.addIssue({
          code: "custom",
          path: ["views", i, "pages", j],
          message: `page "${file}" is not listed in pages`,
        });
      });
      checkId(view.id, ["views", i]);
      view.cells.forEach((cell, k) =>
        checkId(cell.id, ["views", i, "cells", k]),
      );
    });
  },
);
