import {
  alignPolygons,
  fitBounds,
  interpolate,
  type Camera,
  type Point,
  type Viewport,
} from "@panelwalker/geometry";
import { formatHexColor, mixColors, parseHexColor, type Rgb } from "./color.js";
import { easeInOutCubic, type Easing } from "./easing.js";
import type { PlaybackView, Step } from "./steps.js";

/** Default camera padding, as a fraction of the viewport's shorter side. */
export const DEFAULT_PADDING = 0.04;
/** Below this |ln(z1 / z0)| the zoom is treated as unchanged. */
const EQUAL_ZOOM_LOG = 1e-9;

/**
 * The most layers a running transition may have, counting its target. Every
 * layer keeps a decoded page in memory and costs a draw per frame. A reader
 * who interrupts each cross-fade would otherwise stack one more layer per tap
 * without end. When the stack is too tall, the least visible layers are
 * dropped as the transition starts, so a very quick tapper may see a small
 * jump.
 */
export const MAX_TRANSITION_LAYERS = 4;

/** One page image of the stack under the clip, with its opacity. */
export interface Layer {
  view: PlaybackView;
  /** 0..1. */
  alpha: number;
}

/** Everything one frame shows. */
export interface Frame {
  camera: Camera;
  /** Clip polygon in view space. */
  mask: readonly Point[];
  /** `#rrggbb`, lowercase. */
  background: string;
  /** Page images drawn bottom to top; the bottom layer is opaque. */
  layers: readonly Layer[];
}

export interface MotionOptions {
  /** Maps progress 0..1 to eased progress. Default: ease-in-out cubic. */
  easing?: Easing;
  /**
   * Margin around the fitted box, as a fraction of the viewport's shorter
   * side. Default 0.04.
   */
  padding?: number;
}

/** What `startTransition` accepts: motion options plus where to start. */
export interface StartOptions extends MotionOptions {
  /**
   * The camera on screen when resting on `from` (a `Step`), if it differs from
   * the step's fit camera, such as a reader's zoom. Ignored when `from` is a
   * running transition.
   */
  fromCamera?: Camera;
  /**
   * How long the transition lasts, in ms; 0 or less makes it done at once.
   * Default: the target step's own `transitionMs`.
   */
  durationMs?: number;
}

/** A transition that is running, and how far it has got. */
export interface InFlight {
  transition: Transition;
  elapsedMs: number;
}

/**
 * A prepared transition. The fields are internal: use `frameAt`, `isDone`,
 * `startTransition` and `resizeTransition`. A transition is immutable.
 */
export interface Transition {
  readonly target: Step;
  readonly durationMs: number;
  readonly viewport: Viewport;
  readonly easing: Easing;
  readonly padding: number;
  /** The settled step this started from; null if it started mid-flight. */
  readonly fromStep: Step | null;
  readonly fromCamera: Camera;
  readonly toCamera: Camera;
  readonly fromBackground: Rgb;
  readonly toBackground: Rgb;
  readonly fromLayers: readonly Layer[];
  /** Aligned outlines, same length; computed once. */
  readonly fromMask: readonly Point[];
  readonly toMask: readonly Point[];
}

/** @throws RangeError if `padding` is not a fraction from 0 to below 0.5. */
export function checkPadding(padding: number): number {
  if (padding >= 0 && padding < 0.5) return padding;
  throw new RangeError("padding must be from 0 to below 0.5");
}

function clamp01(x: number): number {
  return Number.isNaN(x) ? 0 : Math.min(Math.max(x, 0), 1);
}

function copyPoints(points: readonly Point[]): Point[] {
  return points.map(([x, y]): Point => [x, y]);
}

function stepCamera(step: Step, viewport: Viewport, padding: number): Camera {
  const px = padding * Math.min(viewport.width, viewport.height);
  return fitBounds(step.bounds, viewport, px);
}

/** The frame while resting on `step`. */
export function stepFrame(
  step: Step,
  viewport: Viewport,
  options: MotionOptions = {},
): Frame {
  const padding = options.padding ?? DEFAULT_PADDING;
  return {
    camera: stepCamera(step, viewport, padding),
    mask: copyPoints(step.mask),
    background: formatHexColor(parseHexColor(step.background)),
    layers: [{ view: step.view, alpha: 1 }],
  };
}

function isInFlight(from: Step | InFlight): from is InFlight {
  return "transition" in from;
}

/**
 * Drops layers until the stack plus the target fits `MAX_TRANSITION_LAYERS`.
 * The layer that goes is the least visible one: its alpha times the product of
 * (1 - alpha) of the layers above it. The top layer stays if the target
 * continues it. The bottom layer must stay opaque, so a new bottom gets alpha
 * 1. A stack within the limit is returned as it is.
 */
function limitLayers(layers: readonly Layer[], target: Step): readonly Layer[] {
  const continues = layers[layers.length - 1]?.view === target.view;
  const extra = continues ? 0 : 1;
  if (layers.length + extra <= MAX_TRANSITION_LAYERS) return layers;
  const kept = layers.map(({ view, alpha }): Layer => ({ view, alpha }));
  while (kept.length + extra > MAX_TRANSITION_LAYERS) {
    let weakest = -1;
    let least = Infinity;
    let cover = 1;
    // Top to bottom, so `cover` is what the layers above leave uncovered.
    for (let i = kept.length - 1; i >= 0; i--) {
      const layer = kept[i]!;
      const removable = !(continues && i === kept.length - 1);
      const contribution = layer.alpha * cover;
      // `<=` prefers the lowest layer on a tie.
      if (removable && contribution <= least) {
        least = contribution;
        weakest = i;
      }
      cover *= 1 - layer.alpha;
    }
    kept.splice(weakest, 1);
    if (weakest === 0) kept[0]!.alpha = 1;
  }
  return kept;
}

/**
 * Starts a transition into `to`. `from` is either the step playback is resting
 * on, or a running transition with its elapsed time: the new one then begins
 * exactly at the frame on screen at that moment.
 *
 * A running `from` is first adapted to `viewport` if its size differs.
 * `options` apply to the new transition only.
 */
export function startTransition(
  from: Step | InFlight,
  to: Step,
  viewport: Viewport,
  options: StartOptions = {},
): Transition {
  const padding = options.padding ?? DEFAULT_PADDING;
  const easing = options.easing ?? easeInOutCubic;

  let fromStep: Step | null = null;
  let start: Frame;
  if (!isInFlight(from)) {
    start = stepFrame(from, viewport, { padding });
    if (options.fromCamera) {
      // A custom camera is not refitted on resize.
      start = { ...start, camera: options.fromCamera };
    } else {
      fromStep = from;
    }
  } else {
    const { elapsedMs } = from;
    const { viewport: old } = from.transition;
    const running =
      old.width === viewport.width && old.height === viewport.height
        ? from.transition
        : resizeTransition(from.transition, viewport);
    start = frameAt(running, elapsedMs);
    // A finished transition is a settled step, so a resize refits it.
    if (isDone(running, elapsedMs)) fromStep = running.target;
  }

  const fromLayers = limitLayers(start.layers, to);

  const { from: fromMask, to: toMask } = alignPolygons(start.mask, to.mask);
  return {
    target: to,
    durationMs: options.durationMs ?? to.transitionMs,
    viewport: { width: viewport.width, height: viewport.height },
    easing,
    padding,
    fromStep,
    fromCamera: start.camera,
    toCamera: stepCamera(to, viewport, padding),
    fromBackground: parseHexColor(start.background),
    toBackground: parseHexColor(to.background),
    fromLayers,
    fromMask,
    toMask,
  };
}

/** Whether the transition has run its course at `elapsedMs`. */
export function isDone(transition: Transition, elapsedMs: number): boolean {
  return transition.durationMs <= 0 || elapsedMs >= transition.durationMs;
}

/**
 * The position along the camera's path, 0..1, for eased progress `e`.
 *
 * The zoom is blended by ratio, so `1 / zoom` is not linear in `e`. The
 * visible rectangle's corners are `center ± viewport / (2 * zoom)`; they move
 * in straight lines, at the same rate as the mask points, only if the center
 * and the mask use the position where `1 / zoom` is linear. A mask inside the
 * visible area at both ends then stays inside it throughout.
 */
function pathPosition(e: number, z0: number, z1: number): number {
  const logRatio = Math.log(z1 / z0);
  if (!(Math.abs(logRatio) >= EQUAL_ZOOM_LOG)) return e;
  // (1/zoom(e) - 1/z0) / (1/z1 - 1/z0), with zoom(e) = z0 * exp(e * logRatio).
  const s = Math.expm1(-e * logRatio) / Math.expm1(-logRatio);
  return Number.isFinite(s) ? clamp01(s) : e;
}

function blendLayers(t: Transition, e: number): Layer[] {
  const layers = t.fromLayers.map(({ view, alpha }): Layer => ({
    view,
    alpha,
  }));
  const top = layers[layers.length - 1];
  if (top && top.view === t.target.view) {
    top.alpha = e >= 1 ? 1 : top.alpha + (1 - top.alpha) * e;
  } else if (e > 0) {
    layers.push({ view: t.target.view, alpha: e });
  }
  // Nothing below an opaque layer is visible.
  let opaque = -1;
  layers.forEach((layer, i) => {
    if (layer.alpha >= 1) opaque = i;
  });
  return opaque > 0 ? layers.slice(opaque) : layers;
}

/**
 * The frame at `elapsedMs` after the transition started. At or past the end it
 * is exactly `stepFrame` of the target; times before the start count as 0.
 */
export function frameAt(transition: Transition, elapsedMs: number): Frame {
  const t = transition;
  if (isDone(t, elapsedMs)) return stepFrame(t.target, t.viewport, t);
  const e = clamp01(t.easing(clamp01(elapsedMs / t.durationMs)));
  const z0 = t.fromCamera.zoom;
  const z1 = t.toCamera.zoom;
  const s = pathPosition(e, z0, z1);
  const [x0, y0] = t.fromCamera.center;
  const [x1, y1] = t.toCamera.center;
  const zoom = z0 * Math.exp(e * Math.log(z1 / z0));
  return {
    camera: { center: [x0 + (x1 - x0) * s, y0 + (y1 - y0) * s], zoom },
    mask: interpolate(t.fromMask, t.toMask, s),
    background: formatHexColor(mixColors(t.fromBackground, t.toBackground, e)),
    layers: blendLayers(t, e),
  };
}

/**
 * Adapts a transition to a new viewport size or padding, keeping its duration
 * and progress. The target camera is refitted, and so is the starting camera if it
 * came from a settled step. A starting camera captured mid-flight keeps its
 * center and scales its zoom with the viewport. The mask alignment is reused.
 */
export function resizeTransition(
  transition: Transition,
  viewport: Viewport,
  padding = transition.padding,
): Transition {
  const t = transition;
  const scale = Math.min(
    viewport.width / t.viewport.width,
    viewport.height / t.viewport.height,
  );
  return {
    ...t,
    viewport: { width: viewport.width, height: viewport.height },
    padding,
    fromCamera: t.fromStep
      ? stepCamera(t.fromStep, viewport, padding)
      : { center: t.fromCamera.center, zoom: t.fromCamera.zoom * scale },
    toCamera: stepCamera(t.target, viewport, padding),
  };
}
