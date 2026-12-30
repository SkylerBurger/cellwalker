import type { Cell, View, Walkthrough } from "@panelwalker/format";
import { cryptoRandomBytes, newCellId, type RandomBytes } from "./cell-ids.js";

// Makes a parsed walkthrough pass the writer's strict rules. The reader keeps
// duplicates (it only warns); the CBZ writer refuses them.

export interface RepairCounts {
  /** View ids that were replaced with fresh ones. */
  viewIds: number;
  /** Cell ids that were replaced because another view or cell has the id. */
  cellIds: number;
  /** `pages[]` entries dropped because the file was already listed. */
  pages: number;
}

export interface RepairResult {
  /** The input object itself when nothing needed repair. */
  walkthrough: Walkthrough;
  counts: RepairCounts;
}

/**
 * - Ids are one namespace across views and cells. In document order (a view,
 *   then its cells) the first holder keeps an id and later holders get a fresh
 *   one. Cells without an id are left for `ensureCellIds`.
 * - A repeated `pages[].file` entry is dropped; the first one stays.
 *
 * The parser already drops views that use unlisted pages, and dropping a
 * repeated entry never unlists a file, so no view can reference a missing page
 * afterwards. Nothing is mutated.
 */
export function repairDuplicates(
  doc: Walkthrough,
  randomBytes: RandomBytes = cryptoRandomBytes,
): RepairResult {
  const counts: RepairCounts = { viewIds: 0, cellIds: 0, pages: 0 };

  const files = new Set<string>();
  const pages = doc.pages.filter((p) => {
    if (files.has(p.file)) {
      counts.pages++;
      return false;
    }
    files.add(p.file);
    return true;
  });

  const taken = new Set<string>();
  for (const v of doc.views) {
    if (v.id !== undefined) taken.add(v.id);
    for (const c of v.cells) if (c.id !== undefined) taken.add(c.id);
  }
  const seen = new Set<string>();
  const claim = (id: string | undefined): string | undefined => {
    if (id === undefined) return undefined;
    if (!seen.has(id)) {
      seen.add(id);
      return undefined;
    }
    const fresh = newCellId(taken, randomBytes);
    taken.add(fresh);
    seen.add(fresh);
    return fresh;
  };

  let viewsChanged = false;
  const views = doc.views.map((v): View => {
    const newViewId = claim(v.id);
    let cellsChanged = false;
    const cells = v.cells.map((c): Cell => {
      const fresh = claim(c.id);
      if (fresh === undefined) return c;
      counts.cellIds++;
      cellsChanged = true;
      return { ...c, id: fresh };
    });
    if (newViewId === undefined && !cellsChanged) return v;
    viewsChanged = true;
    if (newViewId !== undefined) counts.viewIds++;
    return {
      ...v,
      ...(newViewId !== undefined ? { id: newViewId } : {}),
      cells: cellsChanged ? cells : v.cells,
    };
  });

  if (counts.pages === 0 && !viewsChanged) return { walkthrough: doc, counts };
  return {
    walkthrough: {
      ...doc,
      pages: counts.pages > 0 ? pages : doc.pages,
      views: viewsChanged ? views : doc.views,
    },
    counts,
  };
}
