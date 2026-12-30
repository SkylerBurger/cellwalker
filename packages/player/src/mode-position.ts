import {
  clamp,
  rectToPolygon,
  viewToPage,
  type Camera,
} from "@panelwalker/geometry";
import type { PlaybackView, Step } from "./steps.js";

// Spec defaults (docs/walkthrough-format.md, section 8), as page mode gets
// them: the reader's page walkthrough sets neither.
const PAGE_MODE_BACKGROUND = "#000000";
const PAGE_MODE_TRANSITION_MS = 400;

export interface PageSliceOptions {
  /** Background of the slice; defaults to the spec default page mode uses. */
  background?: string;
  /** Duration of the transition into the slice; defaults to the spec default. */
  transitionMs?: number;
}

/** Where the reader left guided mode, and the page that switch landed on. */
export interface GuidedDeparture {
  step: number;
  page: string;
}

/**
 * The page file a step belongs to. A cell step belongs to the page under the
 * centre of its bounds, or the nearest page if the centre is on none; a full
 * step to the first page of its view in reading order.
 */
export function stepPage(step: Step): string {
  const { files, layout } = step.view;
  if (step.kind === "full") return files[0]!;
  const { x, y, w, h } = step.bounds;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const hit = viewToPage(layout, cx, clamp(cy, 0, 1));
  if (hit) return files[hit.pageIndex]!;
  let nearest = layout.pages[0]!;
  let distance = Infinity;
  for (const page of layout.pages) {
    const d = Math.max(
      page.offsetX - cx,
      cx - (page.offsetX + page.scaledWidth),
      0,
    );
    if (d < distance) {
      nearest = page;
      distance = d;
    }
  }
  return files[nearest.pageIndex]!;
}

/**
 * Whether to suggest page mode: strictly more than half of the walkthrough's
 * views have no step (spec section 9.1).
 */
export function suggestPageMode(
  viewCount: number,
  steps: readonly Step[],
): boolean {
  const played = new Set(steps.map((s) => s.view.viewIndex)).size;
  return (viewCount - played) * 2 > viewCount;
}

/**
 * The page to show in page mode for `page`, as an index into `bookFiles`. If
 * `usable` rejects its index, the next usable page in book order, else the
 * closest earlier one. Null if there is none.
 */
export function pageLanding(
  page: string,
  bookFiles: readonly string[],
  usable: (index: number) => boolean,
): number | null {
  const at = Math.max(bookFiles.indexOf(page), 0);
  for (let i = at; i < bookFiles.length; i++) if (usable(i)) return i;
  for (let i = at - 1; i >= 0; i--) if (usable(i)) return i;
  return null;
}

/**
 * The step a page starts at in guided mode, as an index into `steps`: the
 * first step of the page, else the first step whose view contains it (its half
 * of a spread may have no step). Null if guided mode never shows the page.
 */
export function pageStep(page: string, steps: readonly Step[]): number | null {
  const own = steps.findIndex((s) => stepPage(s) === page);
  if (own >= 0) return own;
  const containing = steps.findIndex((s) => s.view.files.includes(page));
  return containing >= 0 ? containing : null;
}

/**
 * The step to show in guided mode for `page`, as an index into `steps`. If
 * the reader is on the page that their last departure from guided mode landed
 * on, that exact step. Otherwise the page's `pageStep`; if it has none, that of
 * the following pages in book order, then the earlier ones, closest first. Null
 * if there is no step.
 */
export function stepLanding(
  page: string,
  bookFiles: readonly string[],
  steps: readonly Step[],
  departure?: GuidedDeparture,
): number | null {
  if (
    departure &&
    departure.page === page &&
    departure.step >= 0 &&
    departure.step < steps.length
  ) {
    return departure.step;
  }
  const at = bookFiles.indexOf(page);
  const candidates = [
    page,
    ...bookFiles.slice(at + 1),
    ...bookFiles.slice(0, Math.max(at, 0)).reverse(),
  ];
  for (const candidate of candidates) {
    const step = pageStep(candidate, steps);
    if (step !== null) return step;
  }
  return null;
}

/**
 * A full-page step inside a guided view: the slice of `view` that `file`
 * occupies, so fitting the camera to it frames the page as page mode does.
 * The step keeps the guided view, so its pages draw. Null if `file` is not in
 * the view.
 */
export function pageSliceStep(
  view: PlaybackView,
  file: string,
  options: PageSliceOptions = {},
): Step | null {
  const page = view.layout.pages[view.files.indexOf(file)];
  if (!page) return null;
  // Pages are laid out side by side, each scaled to height 1.
  const bounds = { x: page.offsetX, y: 0, w: page.scaledWidth, h: 1 };
  return {
    kind: "full",
    view,
    cellIndex: null,
    bounds,
    mask: rectToPolygon(bounds),
    background: options.background ?? PAGE_MODE_BACKGROUND,
    transitionMs: options.transitionMs ?? PAGE_MODE_TRANSITION_MS,
  };
}

/**
 * The camera of a zoomed page, expressed in the guided view's space. `from`
 * and `to` are slices of the same page (from `pageSliceStep`), in page mode's
 * view and in the guided view. The page has height 1 in both and the same
 * width, so the zoom is unchanged and the centre shifts by the difference of
 * the page's offsets. Null if the two slices differ in size, as the camera
 * could not be carried over then.
 */
export function mapSliceCamera(
  camera: Camera,
  from: Step,
  to: Step,
): Camera | null {
  const same =
    Math.abs(from.bounds.w - to.bounds.w) < 1e-9 &&
    Math.abs(from.bounds.h - to.bounds.h) < 1e-9;
  if (!same) return null;
  const [x, y] = camera.center;
  return { center: [x + (to.bounds.x - from.bounds.x), y], zoom: camera.zoom };
}
