import type { ParseResult, Walkthrough } from "@cellwalker/format";
import { buildSteps, type ReaderBook } from "@cellwalker/player";

/** What the preview needs from the open CBZ; a `Cbz` satisfies it by shape. */
export type PreviewSource = Omit<ReaderBook, "readWalkthrough">;

/**
 * A book for the shared `Reader`: pages come from the CBZ, but the walkthrough
 * is the given working copy, not the one stored in the file. The caller should
 * pass a snapshot; later edits do not reach a preview that is already open.
 */
export function previewBook(
  source: PreviewSource,
  walkthrough: Walkthrough,
): ReaderBook {
  const result: ParseResult = { ok: true, walkthrough, issues: [] };
  return {
    pages: source.pages,
    readPage: (path) => source.readPage(path),
    readPageSize: (path) => source.readPageSize(path),
    readWalkthrough: () => Promise.resolve(result),
  };
}

/**
 * The step index the reader should start at for a selection, using the
 * player's own step builder (the same call `Reader` makes, so indexes agree).
 * Without a cell the view's first step is used (a leading full-page step
 * counts). Anything that has no step falls back to 0.
 */
export function previewStartStep(
  source: Pick<PreviewSource, "pages">,
  walkthrough: Walkthrough,
  viewIndex: number,
  cellIndex: number | null,
): number {
  const present = new Set(source.pages.map((p) => p.path));
  const missingFiles = new Set(
    walkthrough.pages.map((p) => p.file).filter((f) => !present.has(f)),
  );
  const steps = buildSteps(walkthrough, { missingFiles });
  if (cellIndex !== null) {
    const exact = steps.findIndex(
      (s) => s.view.viewIndex === viewIndex && s.cellIndex === cellIndex,
    );
    if (exact >= 0) return exact;
  }
  const first = steps.findIndex((s) => s.view.viewIndex === viewIndex);
  return first >= 0 ? first : 0;
}
