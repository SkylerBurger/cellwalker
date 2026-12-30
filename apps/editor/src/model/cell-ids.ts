import type { Cell, Walkthrough } from "@panelwalker/format";

// Cell ids are optional in the format; the editor fills them so list rows have
// a stable identity (for drag-to-reorder). Format: "c-" + 8 base36 characters.

const ID_LENGTH = 8;
const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

/** Returns `count` random bytes. Injectable so tests can force collisions. */
export type RandomBytes = (count: number) => Uint8Array;

export const cryptoRandomBytes: RandomBytes = (count) =>
  crypto.getRandomValues(new Uint8Array(count));

/**
 * A new id not in `taken`; retries on collision. The id is NOT added to
 * `taken`: callers that make several ids add each one themselves.
 */
export function newCellId(
  taken: ReadonlySet<string>,
  randomBytes: RandomBytes = cryptoRandomBytes,
): string {
  for (;;) {
    const bytes = randomBytes(ID_LENGTH);
    let id = "c-";
    for (let i = 0; i < ID_LENGTH; i++) {
      // Bytes >= 252 are skipped below to keep the choice uniform (252 = 7*36).
      id += ALPHABET[(bytes[i] ?? 0) % ALPHABET.length];
    }
    const biased = bytes.some((b) => b >= 252);
    if (!biased && !taken.has(id)) return id;
  }
}

/** Every cell id in the walkthrough, across all views. */
export function collectCellIds(doc: Walkthrough): Set<string> {
  const ids = new Set<string>();
  for (const v of doc.views) {
    for (const c of v.cells) if (c.id !== undefined) ids.add(c.id);
  }
  return ids;
}

/**
 * Gives every cell a unique id. Returns `doc` itself when nothing changes.
 *
 * Cells without an id get a new one. Duplicate ids within the file (the format
 * requires uniqueness): the first cell in view/cell order keeps the id and
 * later duplicates are re-id'd. Other fields, including unknown keys, are kept;
 * views with no changed cell keep their identity.
 */
export function ensureCellIds(
  doc: Walkthrough,
  randomBytes: RandomBytes = cryptoRandomBytes,
): Walkthrough {
  const taken = collectCellIds(doc);
  // View ids share the namespace; a new cell id must not collide with one.
  for (const v of doc.views) if (v.id !== undefined) taken.add(v.id);
  const seen = new Set<string>();
  let changed = false;

  const views = doc.views.map((v) => {
    let viewChanged = false;
    const cells = v.cells.map((c): Cell => {
      if (c.id !== undefined && !seen.has(c.id)) {
        seen.add(c.id);
        return c;
      }
      const id = newCellId(taken, randomBytes);
      taken.add(id);
      seen.add(id);
      viewChanged = true;
      return { ...c, id };
    });
    if (!viewChanged) return v;
    changed = true;
    return { ...v, cells };
  });

  return changed ? { ...doc, views } : doc;
}
