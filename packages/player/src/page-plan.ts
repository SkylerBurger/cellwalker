import type { Viewport } from "@panelwalker/geometry";
import { stepFrame, type MotionOptions } from "./transition.js";
import type { PlaybackView, Step } from "./steps.js";

const DEFAULT_NEIGHBOURS = 1;
const DEFAULT_MAX_PIXELS = 8_000_000;

/** A page image to have decoded, and the pixel size to decode it at. */
export interface PageRequest {
  file: string;
  width: number;
  height: number;
}

export interface PlanPagesOptions {
  /** Distinct views to cover on each side of the current one. Default 1. */
  neighbours?: number;
  /** Cap on width x height of one decoded page. Default 8,000,000. */
  maxPixels?: number;
  /** Camera padding, as in `MotionOptions`. Default: the playback default. */
  padding?: number;
  /**
   * How far the reader has zoomed in on the current view, as a multiple of its
   * fit. Multiplies the size requested for that view only. Below 1 counts as
   * 1, so zooming out keeps the detail for returning to the fit. Default 1.
   */
  zoomFactor?: number;
}

/** The views around `index`, nearest first, alternating next and previous. */
function nearbyViews(
  steps: readonly Step[],
  index: number,
  neighbours: number,
): PlaybackView[] {
  const current = steps[index]!.view;
  const collect = (direction: 1 | -1): PlaybackView[] => {
    const found: PlaybackView[] = [];
    let last = current;
    for (
      let i = index + direction;
      i >= 0 && i < steps.length && found.length < neighbours;
      i += direction
    ) {
      const view = steps[i]!.view;
      if (view !== last) found.push(view);
      last = view;
    }
    return found;
  };
  const next = collect(1);
  const previous = collect(-1);
  const views = [current];
  // `neighbours` may be huge or infinite: stop at the views actually found.
  const rounds = Math.min(neighbours, Math.max(next.length, previous.length));
  for (let i = 0; i < rounds; i++) {
    if (next[i]) views.push(next[i]!);
    if (previous[i]) views.push(previous[i]!);
  }
  return views;
}

/**
 * Plans which page images to have decoded while the reader is at
 * `steps[index]`, nearest views first (current, next, previous, then further
 * out), at the pixel size playback needs.
 *
 * A page is 1 view unit tall, so the closest zoom over a view's steps, times
 * `pixelRatio`, is the height in device pixels it must be decoded at. The size
 * never exceeds the page's own size or `maxPixels`. A file used by several of
 * the planned views is listed once, at its first position, at the largest size.
 *
 * @throws RangeError if `index` is not a step index.
 */
export function planPages(
  steps: readonly Step[],
  index: number,
  viewport: Viewport,
  pixelRatio: number,
  options: PlanPagesOptions = {},
): PageRequest[] {
  if (!Number.isInteger(index) || index < 0 || index >= steps.length) {
    throw new RangeError("index is not a step index");
  }
  const requested = options.neighbours ?? DEFAULT_NEIGHBOURS;
  const neighbours = Number.isNaN(requested)
    ? DEFAULT_NEIGHBOURS
    : Math.max(0, requested);
  const maxPixels = options.maxPixels ?? DEFAULT_MAX_PIXELS;
  const zoomed = options.zoomFactor ?? 1;
  const zoomFactor = Number.isFinite(zoomed) && zoomed > 1 ? zoomed : 1;
  const motion: MotionOptions = { padding: options.padding };

  const views = nearbyViews(steps, index, neighbours);
  const zoom = new Map<PlaybackView, number>();
  for (const step of steps) {
    if (!views.includes(step.view)) continue;
    const z = stepFrame(step, viewport, motion).camera.zoom;
    zoom.set(step.view, Math.max(zoom.get(step.view) ?? 0, z));
  }

  const requests = new Map<string, PageRequest>();
  for (const view of views) {
    const needed =
      zoom.get(view)! * pixelRatio * (view === views[0] ? zoomFactor : 1);
    view.files.forEach((file, i) => {
      const page = view.layout.pages[i]!;
      let height = Math.min(needed, page.height);
      let width = (height * page.width) / page.height;
      const area = width * height;
      if (area > maxPixels) {
        const k = Math.sqrt(maxPixels / area);
        width *= k;
        height *= k;
      }
      let w = Math.round(width);
      let h = Math.round(height);
      if (w * h > maxPixels) {
        w = Math.floor(width);
        h = Math.floor(height);
      }
      w = Math.min(Math.max(w, 1), page.width);
      h = Math.min(Math.max(h, 1), page.height);

      const known = requests.get(file);
      if (known) {
        known.width = Math.max(known.width, w);
        known.height = Math.max(known.height, h);
      } else {
        requests.set(file, { file, width: w, height: h });
      }
    });
  }
  return [...requests.values()];
}
