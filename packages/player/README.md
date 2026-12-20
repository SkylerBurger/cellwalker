# @cellwalker/player

Playback engine. It plays a walkthrough on a canvas: it moves between steps with a camera pan and zoom and a mask morph, keeps the pages near the reader decoded, and draws only while something changes. It draws with Canvas 2D. It has no UI and no input handling: the host calls `next()` and `previous()`.

## Usage

```ts
import { openCbz } from "@cellwalker/cbz";
import { Player } from "@cellwalker/player";

const cbz = await openCbz(file); // a File or Blob
const parsed = await cbz.readWalkthrough();
if (!parsed?.ok) throw new Error("No usable walkthrough");
const { walkthrough } = parsed;

// Pages the walkthrough lists but the archive lacks; their views are skipped.
const present = new Set(cbz.pages.map((page) => page.path));
const missingFiles = new Set(
  walkthrough.pages.map((page) => page.file).filter((f) => !present.has(f)),
);

const stage = document.querySelector<HTMLElement>("#stage")!;
const canvas = document.querySelector<HTMLCanvasElement>("#canvas")!;

const player = new Player({
  canvas,
  walkthrough,
  // The PageSource: a page file name in, its bytes out.
  source: { readPage: (file) => cbz.readPage(file) },
  missingFiles,
  onEvent: (event) => {
    if (event.type === "boundary") console.log(`at the ${event.edge}`);
  },
});

// The app sets the canvas's CSS size; the player sets only its pixel size.
const observer = new ResizeObserver(() => {
  const { width, height } = stage.getBoundingClientRect();
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  player.resize(width, height, window.devicePixelRatio);
});
observer.observe(stage);

// Connect your own input. Before the first resize, next() only changes the
// starting step.
canvas.addEventListener("click", () => player.next());

// Later:
observer.disconnect();
player.destroy();
await cbz.close();
```

`PageSource` is `{ readPage(file: string): Promise<Blob> }`. `Cbz.readPage` accepts a page's path, which is the file name the walkthrough uses, so the adapter is one line.

The demo also watches `matchMedia("(resolution: <ratio>dppx)")`, because a change of `devicePixelRatio` alone (for example a move to another display) does not fire a `ResizeObserver`.

## API

### `new Player(options)`

| Option         | Default                                      | Meaning                                                                      |
| -------------- | -------------------------------------------- | ---------------------------------------------------------------------------- |
| `canvas`       | required                                     | The canvas to draw on. Needs a 2D context.                                   |
| `walkthrough`  | required                                     | A parsed `Walkthrough` from `@cellwalker/format`. It is not validated again. |
| `source`       | required                                     | The `PageSource` that supplies page images.                                  |
| `onEvent`      | none                                         | Called with each `PlayerEvent`.                                              |
| `startIndex`   | `0`                                          | Index of the first step to show.                                             |
| `missingFiles` | none                                         | Page files absent from the archive. Views that use them are skipped.         |
| `easing`       | ease-in-out cubic (`easeInOutCubic`)         | Maps progress 0..1 to eased progress.                                        |
| `padding`      | `0.04`                                       | Margin around the fitted box, as a fraction of the viewport's shorter side.  |
| `neighbours`   | `1`                                          | Views to keep decoded on each side of the current one.                       |
| `maxPixels`    | `8000000`                                    | Cap on width x height of one decoded page.                                   |
| `renderer`     | `CanvasRenderer` on `canvas`                 | Any `Renderer`. For tests or another backend.                                |
| `decode`       | `createImageBitmap` with high-quality resize | Turns a page's `Blob` and a size request into an `ImageBitmap`.              |
| `clock`        | `performance.now`, `requestAnimationFrame`   | A `Clock`: `now()`, `requestFrame(cb)`, `cancelFrame(id)`.                   |

Steps come from the walkthrough (spec section 7): a cell, a `full` cell, or a full-view step added by `showFullPage`. Views that use a page the walkthrough does not list, or a page in `missingFiles`, produce no steps. A cell that cannot be played is skipped, as the spec says for invalid cells (sections 6.2 and 9.2): a polygon with fewer than 3 distinct points, or a cell whose box has no width and no height. "Distinct" follows `alignPolygons`: points closer than 1e-9 of the outline's larger side count as one. A collinear polygon with 3 distinct points is kept. The `showFullPage` rules then apply to the cells that remain, `cellIndex` stays the index in the view's original `cells`, and a view whose cells are all skipped gives one full-view step. The constructor throws `RangeError` if `startIndex` is not a step index. A walkthrough with no playable step is allowed: the player then does nothing.

The duration of a transition comes from the walkthrough (`transitionMs`, 400 ms by default). There is no player option for it.

### Methods

- `resize(width, height, pixelRatio)`: sets the drawing size in CSS pixels. See "Size" below.
- `next()`, `previous()`: move one step from the step being waited for or shown. At the first or last step they emit `boundary`.
- `goTo(index)`: moves to a step. Throws `RangeError` if `index` is not a step index.
- `destroy()`: cancels the pending frame, closes every decoded page and stops all events. Calls after it do nothing.

### Getters

- `steps`: the step list, `readonly Step[]`.
- `index`: the step shown or being moved to; `null` until the first step is shown. During a transition it is already the target.
- `loading`: whether the player is waiting for the pages of its target.

### Events

`onEvent` receives a `PlayerEvent`:

- `{ type: "step", index, step }`: playback starts moving to a step, or shows the first one. It fires when the transition starts, not when it ends. There is no event for the end of a transition.
- `{ type: "loading", loading, index }`: started or stopped waiting for the pages of step `index`.
- `{ type: "error", viewIndex, file, cause }`: a view was skipped because a page failed to load. `viewIndex` is the index in `walkthrough.views`.
- `{ type: "boundary", edge: "start" | "end" }`: the reader tried to go past the first or last step, or nothing playable is left in the direction of travel.

## Behaviour a host needs to know

### Size

The app sets the canvas's CSS size (width and height) and calls `resize(width, height, pixelRatio)`. The player sets only the canvas's pixel size, to the CSS size times `pixelRatio`, rounded. Resizing clears the canvas, and the player draws again at once.

Nothing loads before the first real size. A width, height or ratio that is not a positive, finite number means the canvas is hidden: drawing stops and the frame loop is cancelled until the next real size. While hidden, no new page is requested and `loading` is `false`. A transition that was running keeps its clock, so it has ended when the canvas is shown again. A resize during a transition adapts the transition and keeps its progress.

### Moving

- Taps while loading add up. `next()` counts from the step the player is waiting for, so three taps while a page loads move three steps ahead, and the player then goes straight to the last one. The intermediate steps are not shown. `loading` is reported once, for the latest target.
- Input mid-transition continues from what is on screen. The new transition starts from the current frame: camera, mask, background and page layers.
- `goTo` to the step already shown cancels a pending move.
- The first step is drawn without a transition, as soon as its pages are ready. Until then the canvas shows the step's background color, without pages.

### Failed pages

A page fails if `readPage` or the decoder rejects or throws.

- The player emits `error` and skips the whole view that uses the page, in the direction of travel. Going forward, it tries the next step that is on a different view. Going backward, the previous one.
- If nothing is left in that direction, it emits `boundary` and stays on the step it was on.
- Before any step has been shown, the search for a first step goes forward from `startIndex`, then backward from it. If nothing is playable, there are `error` events but no `boundary`, and `index` stays `null`. The next `next()`, `previous()` or `goTo()` tries again.
- A failed page is not retried while it stays among the pages wanted. It is tried again when the reader comes back to it after it has left that set (it is no longer near the current step). Resizing does not retry it.

### Memory

The player decodes the pages of the current view and of `neighbours` views on each side (default 1, so up to three views, and a spread has two pages). Pages of the current view are loaded first, then the next, then the previous. At most 2 pages load at a time.

Each page is decoded at the size playback needs, not at its file size. A page is 1 view unit tall, so the height in device pixels is the highest zoom over that view's steps times `pixelRatio`. That height is never above the page's own height, and the page is never decoded above `maxPixels` (8 megapixels by default). A decoded page takes about 4 bytes per pixel, so the cap is roughly 32 MB for one page. A page still on screen during a transition is kept even if it is no longer in the plan. Pages that are not needed any more are closed.

A running transition has at most 4 page layers, counting its target (`MAX_TRANSITION_LAYERS`). Each layer holds a decoded page, and each one costs a draw per frame, so the limit keeps memory and drawing cost bounded when the reader interrupts every cross-fade. When a new transition would go over the limit, the least visible layers are dropped as it starts: the one with the lowest opacity times what the layers above it leave uncovered. The top layer stays if the target continues it, and a new bottom layer becomes opaque. A very quick tapper may see a small jump when a layer is dropped. A transition within the limit is not changed. So at most 4 views' pages are kept on screen on top of the planned ones, and only the planned pages stay open once playback rests.

`neighbours` may be `Infinity` (every view is planned) or a very large number; `NaN` means the default.

A page is decoded again, larger, when the needed height grows by more than 10 percent (for example after the window gets bigger). It is never decoded again at a smaller size.

If the browser does not support the resize options of `createImageBitmap`, the default decoder decodes the page at its file size, and the cap does not apply. Pass `decode` to change this.

### Drawing

Frames are drawn only while something changes: while a transition runs, after a resize, when the first step shows, and when a page the reader is looking at arrives or is replaced by a larger one. At rest the player draws nothing and holds no frame callback.

Callbacks may call any method. Events are queued while the player changes state and delivered in order once it is consistent. A call from inside `onEvent` returns at once, and the outer loop delivers the events it queued. If `onEvent` throws, the remaining events are still delivered and the first error is rethrown at the end of the call that was delivering them.

## How it is built

Each part is a separate module and is exported, so it can be used or tested alone.

- **Steps** (`buildSteps`): turns a walkthrough into a flat list of steps. Each step has the view's layout, the bounds the camera fits, the mask polygon, the background, and the transition duration. All steps of one view share the same view object, so a view change is a change of identity. Settings cascade cell, view, walkthrough defaults, spec defaults.
- **Transitions** (`startTransition`, `frameAt`, `stepFrame`, `resizeTransition`): a transition is prepared once, with the cameras fitted and the masks aligned with `alignPolygons` from `@cellwalker/geometry`. `frameAt(transition, elapsedMs)` then gives a frame: camera, mask, background and page layers. A view change cross-fades the page images, with at most 4 layers at once (see Memory); the background color mixes per channel in sRGB.
- **Renderer** (`Renderer`, `CanvasRenderer`): paints a given frame and makes no playback decisions. It fills the background, draws the page layers, then paints the background over everything outside the mask. It does this with a filled path rather than `clip()`, so the mask edge is anti-aliased. Each page image is stretched to its page's rectangle, so a smaller decoded page still lines up. Another renderer, such as WebGL, can implement the same interface.
- **Page plan and cache** (`planPages`, `PageCache`): the plan lists the pages to have and the size to decode each at. The cache loads them with limited concurrency, upgrades pages that need a larger size, and closes pages that are no longer wanted or kept.
- **Player** (`Player`): holds the state (the step at rest or the transition running, the pending target, the size), reacts to page results, and runs the frame loop.

### Zoom, center and mask

The zoom is blended by ratio: `zoom(e) = z0 * (z1 / z0) ^ e`, where `e` is the eased progress. This zooms by the same factor in each equal slice of time. A linear zoom would seem fast at the start of a zoom-in and slow at the end.

The center and the mask do not use `e` directly. They use the position `s` where `1 / zoom` is linear. The visible rectangle has corners at `center ± viewport / (2 * zoom)`. With this `s`, those corners move in straight lines, at the same rate as the points of the mask. A mask that is inside the visible area at both ends then stays inside it for the whole transition, so the clip never slides off the screen. If the zoom does not change, `s` equals `e`.

## Demo and benchmark

The demo is a development page in the viewer app. It is not part of the production build.

```sh
pnpm --filter @cellwalker/viewer dev
```

Open `http://localhost:5174/player-demo.html`. To open it on a phone on the same network, start the server with `pnpm --filter @cellwalker/viewer dev --host` and use the computer's address.

It plays a generated sample book (left to right or right to left) or a CBZ you open from disk; the file stays in the browser. Use Prev, Next, the arrow keys, or click the left or right half of the canvas. Auto plays on its own. Under Settings you can override the transition duration for every step.

Run benchmark plays up to 60 transitions from the first step and then shows a text report: content, canvas size and pixel ratio, frame count, average fps, median, 95th percentile and worst frame time, the display refresh rate, dropped frames, and the user agent. Copy puts it on the clipboard. A frame counts as dropped when its interval is longer than 1.5 refresh intervals, and each such frame counts as the intervals it missed.

The refresh rate is measured before the run, with nothing animating, from about 60 idle `requestAnimationFrame` ticks (the median interval, snapped to a common rate). It is not taken from the benchmark frames, because a run that is steadily slow would then look like a slow display and report no drops. If the measurement fails (for example the tab is hidden and frames stop, or the timeout of 3 seconds passes), the rate is estimated from the benchmark frames and the report says so. The report line says whether the rate was measured or estimated. A display may switch to a different rate while animating, so the average fps is the number to trust.

In the demo, a message about a page that failed to load stays on screen until the next user action or content change, next to any loading text.

### Measurements

Transitions of 400 ms, 60 transitions per comic.

| Device                                               | Content               | Average fps | Worst frame | Dropped frames |
| ---------------------------------------------------- | --------------------- | ----------- | ----------- | -------------- |
| Desktop, Chrome 159, Windows, 1864 x 1029 device px  | one real comic        | 59.9        | 34.1 ms     | 2 of 1,496     |
| Pixel 10 Pro Fold, Chrome 161, 2076 x 1756 device px | real comic 1          | 60.0        | 22.6 ms     | 0 of 1,440     |
| Pixel 10 Pro Fold, Chrome 161, 2076 x 1756 device px | real comic 2          | 60.0        | 17.5 ms     | 0 of 1,440     |
| Pixel 10 Pro Fold, Chrome 161, 2076 x 1756 device px | generated sample book | 59.8        | 66.7 ms     | 3 of 893       |
| Pixel 7 Pro, Chrome 161, 1440 x 2500 device px       | real comic 1          | 60.0        | 27.3 ms     | 1 of 1,445     |
| Pixel 7 Pro, Chrome 161, 1440 x 2500 device px       | real comic 2          | 59.9        | 31.2 ms     | 2 of 1,447     |
| Pixel 7 Pro, Chrome 161, 1440 x 2500 device px       | generated sample book | 58.8        | 116.9 ms    | 17 of 884      |

The sample book plays 26 transitions of 0 to 1,200 ms.

The refresh rate was 60 Hz in every run: measured while idle on the Pixel 7 Pro, and estimated from the benchmark frames in the other runs, which were made before the idle measurement was added.

The Pixel 10 Pro Fold is a high-end phone. The Pixel 7 Pro is a 2022 flagship and stands in for a mid-range phone. Real comics hold 60 fps on both, so there is no reason to add WebGL now. The sample book is built to be demanding (spreads, concave cells, varied durations) and drops some frames on the Pixel 7 Pro; the cause of its worst frame has not been traced.

## Known limits

- With a concave cell, the mask can briefly cross itself in the middle of a morph. It is exact at both ends. See the geometry package.
- A new transition always starts from rest. When the reader taps quickly, the new transition begins at the frame on screen, but its easing starts slow, so the speed of the earlier transition is not carried over.
- Input handling (taps, swipes, keys) and plain page mode are not included. They come with CW-11.
