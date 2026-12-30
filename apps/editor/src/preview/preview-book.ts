import type { ParseResult, Shape, Walkthrough } from "@panelwalker/format";
import {
  buildSteps,
  type ReaderBook,
  type ReaderEvent,
} from "@panelwalker/player";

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

/** The editor selection a preview position maps to. */
export interface PreviewSelection {
  view: number;
  cell: number | null;
}

/**
 * The view and cell a reader event shows, for selecting them in the editor.
 * Only guided-mode position events count; page mode and every other event
 * give null. A full-page step has no cell.
 */
export function selectionFromPosition(
  event: ReaderEvent,
): PreviewSelection | null {
  if (event.type !== "position" || event.mode !== "guided") return null;
  return { view: event.viewIndex, cell: event.cellIndex };
}

/** The cell Preview can edit now: where it is, and the shape to edit. */
export interface PreviewEditTarget {
  viewIndex: number;
  cellIndex: number;
  /** The reader step of this cell in the walkthrough the target was read from. */
  stepIndex: number;
  /** The view's layout width, for clamping a drag. */
  viewWidth: number;
  shape: Shape;
}

/**
 * The cell at `selection` in `walkthrough` if it has a polygon or rect shape
 * and a reader step, else null (no cell, a full-view cell, or no such step).
 * The step index comes from the player's own step builder, so it can go
 * straight to `Reader.replaceWalkthrough` for the same cell.
 */
export function previewEditTarget(
  source: Pick<PreviewSource, "pages">,
  walkthrough: Walkthrough,
  selection: PreviewSelection | null,
): PreviewEditTarget | null {
  if (!selection || selection.cell === null) return null;
  const shape =
    walkthrough.views[selection.view]?.cells?.[selection.cell]?.shape;
  if (!shape || (shape.type !== "polygon" && shape.type !== "rect"))
    return null;
  const present = new Set(source.pages.map((p) => p.path));
  const missingFiles = new Set(
    walkthrough.pages.map((p) => p.file).filter((f) => !present.has(f)),
  );
  const steps = buildSteps(walkthrough, { missingFiles });
  const stepIndex = steps.findIndex(
    (s) =>
      s.view.viewIndex === selection.view && s.cellIndex === selection.cell,
  );
  if (stepIndex < 0) return null;
  return {
    viewIndex: selection.view,
    cellIndex: selection.cell,
    stepIndex,
    viewWidth: steps[stepIndex]!.view.layout.width,
    shape,
  };
}

export interface PreviewChrome {
  /** The edit toggle's label, or null when it is not shown. */
  toggleLabel: "Edit shape" | "Done" | null;
  showClose: boolean;
  /**
   * What Esc does: cancel a drag, drop the vertex selection, leave edit mode,
   * or close Preview.
   */
  escAction: "cancel-drag" | "drop-vertex" | "exit-edit" | "close";
}

/**
 * The Preview buttons and Esc behaviour. While editing, the toggle reads
 * "Done" (even on a cell with nothing to edit) and Close is hidden so a stray
 * click cannot close Preview; Esc steps out one level at a time.
 */
export function previewChrome(state: {
  editing: boolean;
  editable: boolean;
  dragging: boolean;
  vertexSelected: boolean;
}): PreviewChrome {
  return {
    toggleLabel: state.editing ? "Done" : state.editable ? "Edit shape" : null,
    showClose: !state.editing,
    escAction: state.dragging
      ? "cancel-drag"
      : !state.editing
        ? "close"
        : state.vertexSelected
          ? "drop-vertex"
          : "exit-edit",
  };
}

/**
 * Whether a keydown is a plain Escape press Preview should handle itself
 * (not one that confirms an IME composition).
 */
export function isPreviewEscape(event: {
  key: string;
  isComposing?: boolean;
}): boolean {
  return event.key === "Escape" && !event.isComposing;
}

/**
 * Whether a drag begun on cell `start` still belongs to `current`. A drag must
 * never commit onto a different cell (a step can change mid-drag).
 */
export function dragIsForTarget(
  start: { viewIndex: number; cellIndex: number },
  current: { viewIndex: number; cellIndex: number } | null,
): boolean {
  return (
    current !== null &&
    start.viewIndex === current.viewIndex &&
    start.cellIndex === current.cellIndex
  );
}

/**
 * Whether closing Preview should select the cell it last showed. The editor
 * must still hold the same book, and the same walkthrough Preview last showed:
 * the one it opened with, or the one its own edits last produced. A book or
 * walkthrough changed by anything else skips the restore.
 */
export function shouldRestoreSelection(
  selection: PreviewSelection | null,
  openBook: unknown,
  now: { book: unknown; walkthrough: Walkthrough | null },
  lastShown: Walkthrough,
): boolean {
  return (
    selection !== null && now.book === openBook && now.walkthrough === lastShown
  );
}
