import * as z from "zod/mini";
import { WalkthroughSchema } from "./schema.js";

// Strict write-side rules. Kept out of `WalkthroughSchema` (the reader only
// warns about these) and out of the JSON Schema. Messages omit the path; the
// caller adds it. Ids of views and cells share one namespace, counted in
// document order like the reader (view, then its cells). In its own module so
// that read-only bundles (the viewer) leave it out.
export const WritableWalkthroughSchema = WalkthroughSchema.check(
  z.superRefine((doc, ctx) => {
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
  }),
);
