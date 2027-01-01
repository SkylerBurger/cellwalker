# @panelwalker/player

Playback engine and reader. It plays a walkthrough on a canvas: it moves between steps with a camera pan and zoom and a mask morph, keeps the pages near the reader decoded, and draws only while something changes. It draws with Canvas 2D.

There are two levels:

- `Reader` is the normal entry point. It opens a book, chooses between guided and page mode, switches between them keeping the place, and reports what it does as events. `attachInput` connects taps, swipes and arrow keys to it.
- `Player` plays one fixed walkthrough with `next()`, `previous()` and `goTo()`. The reader is built on it. Use it directly only for a walkthrough you hold already and no book.

## Reader

```ts
import { openCbz } from "@panelwalker/cbz";
import { attachInput, Reader } from "@panelwalker/player";

const stage = document.querySelector<HTMLElement>("#stage")!;
const canvas = document.querySelector<HTMLCanvasElement>("#canvas")!;

const reader = new Reader({
  canvas,
  onEvent: (event) => {
    if (event.type === "loaded") console.log(event.mode, event.stepCount);
    if (event.type === "position") console.log(event.index + 1, event.stepCount);
  },
});

// The app sets the canvas's CSS size; the reader sets only its pixel size.
const observer = new ResizeObserver(() => {
  const { width, height } = stage.getBoundingClientRect();
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  reader.resize(width, height, window.devicePixelRatio);
});
observer.observe(stage);

const detachInput = attachInput(stage, reader, {
  onMenu: () => console.log("menu tap"),
});

const cbz = await openCbz(file); // a File or Blob
await reader.load(cbz);

// Later:
detachInput();
observer.disconnect();
reader.destroy();
await cbz.close();
```

### Books

`load(book)` takes a `ReaderBook`:

```ts
interface ReaderBook {
  readonly pages: readonly { path: string }[];
  readPage(path: string): Promise<Blob>;
  readPageSize(
    path: string,
  ): Promise<{ width: number; height: number } | undefined>;
  readWalkthrough(): Promise<ParseResult | undefined>;
}
```

An open `Cbz` satisfies it as it is. The player does not depend on the CBZ package, so any object of this shape works.

The book belongs to the caller. The reader never closes it, and it must stay open while the reader uses it: until `load` of another book or `destroy`. Close the old book after `load` of the next one has returned.

`load` resolves when the book is open, or when a newer `load`, `setMode` or `destroy` has replaced the request; only the newest request counts. It does not reject because of the book's contents. It rejects only if `onEvent` throws: the work still finishes, the remaining events are delivered, and the first error is rethrown at the end. Loading a book over a shown one clears the canvas at once; `destroy` leaves the canvas to the host.

### Modes

- `guided`: panel by panel, from the book's walkthrough.
- `page`: one whole page at a time, in book order. A step is a page; there are no cells.

A book opens in guided mode if it has a walkthrough with at least one playable step. Otherwise it opens in page mode, and the `loaded` event's `fallback` says why:

| `fallback.reason`     | Meaning                                              |
| --------------------- | ---------------------------------------------------- |
| `no-walkthrough`      | The book has no walkthrough.                         |
| `invalid`             | The walkthrough could not be parsed.                 |
| `unsupported-version` | Its major version is newer than the reader supports. |
| `unreadable`          | Reading it failed; `cause` holds the error.          |
| `unplayable`          | It parsed, but none of its views can be played.      |

`fallback` is `null` when the book opened in guided mode. The parse `issues` are in the event either way.

`setMode("page" | "guided")` switches. Nothing happens with no book open, during a load, or for `"guided"` if the book cannot be guided. Asking for the current mode cancels a switch in progress. The switch is animated; see "Mode switches" below. The getters `mode`, `canGuide` (whether guided mode is possible), `index`, `stepCount` and `readingDirection` describe the open book. `mode` is `null` with no book.

`load(book, { start: { mode, index } })` opens the book at a saved position instead of its first step. A mode the book cannot be read in is ignored, along with its index, and an index past the end opens the last step.

`load` does not wait for any page. The first `position` event says the first page is on screen. Page mode needs the size of a page before it can show it, so the sizes are read in the background, a few at a time, outward from the current page: nearest first, two pages ahead for every one behind. Moving elsewhere moves the reading there, and turning to a page that is not measured yet waits for that page only (`loading`). For a book opened in guided mode this makes the switch to page mode quick; `measureAtLoad: false` puts it off until the first `setMode("page")`, which then waits for the size of the page it lands on, with the guided view still usable meanwhile.

A page whose header gives no size (some formats, such as AVIF, carry none the reader can read) is read and decoded in full to learn it, at most two at a time and separately from the header reads; `decodeWhole` replaces the decoder (default `createImageBitmap`, and the reader closes what it returns).

Page mode counts every page, so `stepCount` does not change while the sizes come in. A page without a usable size is skipped when the reader gets to it, with an `error` event, like a page that fails to load. When a switch to page mode would land on such a page, the `error` comes with the switch, and `viewIndex` is the page's index. If no page of an opened book can be shown, `loading: false` follows the `error` events with `index` still `null`. If no page has a usable size, the reader stays in guided mode and `setMode` resolves without a `mode` event. If a switch finds nothing it can show, because every page of the new mode fails to load, the old mode's picture is cleared and the `error` events say why.

### Keeping the place

A switch keeps the reader's place. "Where the reader is" is the step playback is heading for, so a move still waiting for its pages (`goTo` right after `load`, or several quick `next()` calls on slow pages) counts, not only the step shown:

- Guided to page: the page of the current step (for a cell, the page under the centre of the cell; for a full-page step, the first page of its view). A page without a usable size goes to the next page that has one, else the closest earlier one.
- Page to guided: if the reader is on the page they left guided mode from, the same step again. Otherwise the first step on that page, else the first step whose view shows it. A page no step uses goes to the same search on the following pages, then the earlier ones.

`suggestPageMode` on the `loaded` event is true when the book opened in guided mode and more than half of the walkthrough's views have no step, so a host can offer page mode.

### Mode switches

Every switch between page and guided mode, from `setMode` or a double-tap, animates instead of cutting. Page to guided zooms from the page shown into the landing cell while the mask morphs from the page's rectangle to the cell's shape. Guided to page is the reverse, and page mode takes over when it ends. Spreads work: the animation runs in the guided view's space.

The `modeSwitchMs` option sets the duration in ms (default 400). `0`, a negative or a non-finite value makes the switch an instant cut. `reader.modeSwitchMs` reads and sets it at run time; a new value applies from the next switch. To turn off all motion, use `animate` (see [Motion, speed and margins](#motion-speed-and-margins)).

- The `mode` event fires when page to guided starts, and at the swap, the end of the animation, for guided to page.
- During guided to page, `next()`, `prev()` and `goTo()` are kept and applied in page mode afterwards; `goTo(n)` lands on the page of guided step `n`.
- `setMode` back to the old mode during an animation reverses it from where it is. `setMode("page")` while guided to page is already animating does nothing: it does not restart the animation and keeps the moves.
- `reader.targetMode` is the mode the reader is heading for: the mode last asked of `setMode`, from the moment the call returns its promise (so before any await) until the switch ends or is stopped, else the same as `mode`; `null` with no book. Guided to page takes time (the page's size may be read first, then the animation), and `mode` still says `"guided"` until it ends. A host with a toggle should pick the mode to ask for from `targetMode`, so a second press reverses the switch; asking for `"page"` again while heading there does nothing.
- Page to guided from a zoomed page starts from the zoomed camera, not the fit, unless a page turn is still moving.
- Double-taps are ignored while anything moves.

### Motion, speed and margins

Three `Reader` options can also be read and set at any time, for a reader's preferences. They apply to the open book and to books opened later, and never change the walkthrough or the reader's place.

- `animate` (default `true`): with `false`, every move between steps or pages, mode switch and zoom reset is an instant cut, whatever `stepMs` and `modeSwitchMs` say. Applies from the next move. The package does not read `prefers-reduced-motion`; a host that honours it should set `animate` to `false` when it matches.
- `stepMs` (default `null`): how long every move between guided steps takes, in ms, instead of each step's `transitionMs`, even one of 0. `0` cuts; `null` uses the walkthrough's times. Page turns and mode switches keep their own time, except that reversing a guided-to-page switch is a move back to the step, in the step's time. Applies from the next move. Throws `RangeError` if it is negative or not finite.
- `padding` (default `0.04`): the margin around the fitted box in both modes, as a fraction of the viewport's shorter side. Applies at once: a running move goes on to the new fit, and a zoom is dropped, as on a resize. Throws `RangeError` unless it is from 0 to below 0.5.

### Moving

`next()` and `prev()` move one step and `goTo(stepIndex)` moves to a step, in the current mode. `goTo` takes a step index, the position in the list of stops, not a cell index: cell indexes restart in each view, and a full-page step may have no cell. It throws `RangeError` for an index that is not a step. `resize(width, height, pixelRatio)` works as `Player.resize` and is remembered for the books opened later.

### Camera and editing

For a host that draws over the canvas (the editor's Preview draws edit handles), `Reader.restingTransform()` returns the camera on screen as a `ViewTransform`, or `null` while the camera moves, before the first step is shown, in page mode, or while hidden. It follows the reader's zoom. See `Player.restingTransform` below.

`replaceWalkthrough(walkthrough, stepIndex)` swaps in an edited walkthrough for the open book without reloading its pages. In guided mode it shows step `stepIndex` of the new walkthrough at once, with no transition, and emits `camera-settled`. In page mode it only stores the walkthrough, for the next switch to guided mode. It does nothing with no open book and throws `RangeError`, changing nothing, if `stepIndex` is not a step of the new walkthrough.

### Reader events

`onEvent` receives a `ReaderEvent`. Callbacks may call any method.

| Event                                                                             | When                                                                                                                      |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `{ type: "loaded", mode, stepCount, issues, fallback, suggestPageMode }`          | A book is open; its first page may still be loading. `stepCount` is 0 if the book has no pages. Resets the loading state. |
| `{ type: "mode", mode, stepCount }`                                               | `setMode` took effect. The getters describe the new mode. Resets the loading state.                                       |
| `{ type: "position", mode, index, stepCount, viewIndex, cellIndex, files, step }` | Playback moves to a step, or shows the first one. `cellIndex` is `null` for a full-page step.                             |
| `{ type: "loading", loading, index }`                                             | Started or stopped waiting for the pages of a step.                                                                       |
| `{ type: "error", viewIndex, file, cause }`                                       | A view was skipped because a page failed to load or has no usable size.                                                   |
| `{ type: "boundary", edge }`                                                      | The reader tried to go past the first or last step.                                                                       |
| `{ type: "camera-moving" }`                                                       | The camera starts to move. `restingTransform()` is `null` until `camera-settled`.                                         |
| `{ type: "camera-settled" }`                                                      | The camera is at rest again. Ask `restingTransform()` for the new mapping.                                                |

`loading`, `error`, `boundary`, `camera-moving` and `camera-settled` are the `Player` events described below. `Player`'s `step` event arrives as `position`, with the mode and the view and cell the step belongs to.

Reset a loading indicator on `loaded` and `mode`, as well as on `loading: false`. Each `load` and each switch makes a new player, and a replaced one may have emitted `loading: true` and never emits the matching `false`.

## Input

`attachInput(element, reader, options)` listens on `element` for taps and swipes (pointer events) and on `options.keyTarget` (default: the element's document) for the arrow keys. It returns a function that detaches everything; calling it again does nothing. A touch tap that acts (it moves, or calls `onMenu`) produces no `click` on the element, because the browser would send that click to whatever the tap just opened, such as a menu; taps in no zone, swipes and gestures on links or controls keep their `click`. It sets `touch-action: pan-y pinch-zoom` on the element while attached, so a horizontal swipe reaches the page instead of starting a pan. While the page is pinch-zoomed it sets `pan-x pan-y pinch-zoom` instead, so the browser can pan the zoomed page in every direction; it follows the `visualViewport` `resize` event. Detaching restores the element's previous inline value.

| Option      | Default                | Meaning                                                                                                  |
| ----------- | ---------------------- | -------------------------------------------------------------------------------------------------------- |
| `tapZones`  | `DEFAULT_TAP_ZONES`    | The tap zones: a list, fixed while attached, or a function of the reading direction, asked at every tap. |
| `onMenu`    | none                   | Called when a tap lands in a `menu` zone.                                                                |
| `keyTarget` | the element's document | Where arrow keys are heard.                                                                              |
| `doubleTap` | on, 250 ms             | `{ enabled?, delay? }`: see Double-tap below.                                                            |

The second argument needs only `next()`, `prev()` and `readingDirection` (`InputTarget`), so a wrapper around a reader works too, for example to stop auto-play on a user move. Double-tap works when it also has `doubleTapTarget` and `doubleTapAt`, which a `Reader` has; without them taps stay instant.

### Double-tap

A double-tap switches between guided and page mode, or goes back to the fit when zoomed in. The second tap must come within `delay` ms (default `DOUBLE_TAP_DELAY`, 250) of the first and within `DOUBLE_TAP_MAX_DISTANCE` (30 CSS px) of it. `Reader.doubleTapAt(x, y)` does the action and returns whether it acted; `Reader.doubleTapTarget(x, y)` says, changing nothing, whether it would. Both take CSS px from the player element's top-left, as `zoomAt` does.

- Zoomed in, in either mode: a double-tap anywhere eases back to the mode's fit (the page fit, or the current cell's fit) over `modeSwitchMs`. The mode does not change. `Reader.resetZoom()` stays instant.
- At fit in page mode: a double-tap on a cell starts guided mode at that cell, animated (see "Mode switches" above). The point is mapped through the camera and tested against each cell's mask; where cells overlap, the first in reading order wins. Off every cell, nothing happens. A book that cannot be guided does nothing.
- At fit in guided mode: a double-tap inside the current cell's mask switches to page mode on that cell's page, at the normal page fit, animated. Outside it, nothing happens.
- While a transition runs, a double-tap is ignored.

The cost is a delay: a tap where `doubleTapTarget` is true (anywhere over a cell, including the next and previous zones) is held for `delay` ms in case a second tap follows, then acts as a plain tap. Taps where it is false, such as off every cell, stay instant. Pass `doubleTap: { enabled: false }` or `{ delay: 0 }` to make every tap instant and turn double-tap off, or a shorter `delay` to trade reliability for speed. Like a `tapZones` list, the option is fixed while attached. Browser double-tap zoom is a separate thing: the element's `touch-action` already stops it, and the viewer's CSS sets `touch-action: manipulation` on the page.

### Tap zones

A tap zone is plain data, so a settings page can store, edit and restore a layout as JSON:

```ts
interface TapZone {
  x: number; // 0..1, left edge, as a fraction of the element
  y: number; // 0..1, top edge
  w: number; // width
  h: number; // height
  action: "next" | "previous" | "menu";
}
```

The default, `DEFAULT_TAP_ZONES`, is three full-height vertical thirds: previous, menu, next. Zones are described for a left-to-right book. `tapActionAt(zones, x, y, direction)` gives the action of the first zone that contains the point, or `null`; so where zones overlap, the earlier one wins. Zones are half-open, so a shared border belongs to the later zone, and a zone that reaches the far edge also owns the edge. A point that no zone contains does nothing.

A right-to-left book mirrors the tap point, not the zones: a left/right layout flips (the previous third is on the right), and a top/bottom layout does not. The direction is read at every gesture, so a book that changes direction needs no re-attaching.

To change the layout while attached, pass a function as `tapZones`. It gets the reading direction (`"ltr"` or `"rtl"`) at every tap, so right-to-left books can have a layout of their own; its zones are still described for a left-to-right book and mirrored. With a list, call the detach function and `attachInput` again. Any layout works: two L shapes, a narrow centre band, top and bottom zones.

### Gestures

- A tap moves at most `TAP_MAX_TRAVEL` (10 CSS px) and lasts at most `TAP_MAX_DURATION` (500 ms). It performs the action of the zone it lands in.
- A swipe travels at least `SWIPE_MIN_TRAVEL` (40 CSS px) horizontally, and at least `SWIPE_HORIZONTAL_RATIO` (2) times farther horizontally than vertically. Swiping left goes forward in a left-to-right book and back in a right-to-left one. A mouse never swipes: dragging with it is selecting. `classifyGesture` is the pure function behind this.
- Anything else does nothing.
- Zoom: the page counts as zoomed when `visualViewport.scale` is above 1 by more than `ZOOM_TOLERANCE` (0.01). Without a `visualViewport` it is never zoomed. While zoomed, nothing is a swipe, because a sideways drag pans the page; a gesture that starts or ends zoomed counts as zoomed. Tap travel is multiplied by the zoom, so the tap limit stays the same finger movement on screen. Mouse taps and arrow keys work zoomed or not.
- Zoomed, the tap zones cover the visible part of the element, not the whole of it, since the rest may be off screen. Unzoomed they cover the whole element, so an on-screen keyboard that shrinks the viewport changes nothing. `visibleArea(rect, viewport)` gives that area (in the same CSS px as `getBoundingClientRect()` and `clientX`), or `null` if none of the element is visible, in which case the gesture is ignored. A host drawing its zones can use it to put them in the same place; `isZoomed(viewport)` is the test it uses.
- A second pointer (a pinch) cancels the gesture. Gestures that start on a link, button, form control or editable element belong to that control. Only the primary button counts.
- `ArrowRight` and `ArrowLeft` go forward and back in a left-to-right book, and the other way round in a right-to-left one. Keys with a modifier, keys that arrive while typing in a form field or editable element, and key events already handled (`defaultPrevented`) are ignored. Holding a key moves once.

## Fullscreen

`createFullscreen(options)` puts the whole page in fullscreen, so a host's toolbars and dialogs stay visible. Create it once per page. It has `supported`, `isActive()`, `toggle()` (call it from a click or a key press; it never rejects) and `subscribe(listener)`, which returns the undo. Read the state from `isActive` and `subscribe`, not from `toggle`, because Esc can leave fullscreen too. `lockEscape: true` sends Esc to the page where the browser has the Keyboard Lock API and the user allows it.

## Player

### Usage

```ts
import { openCbz } from "@panelwalker/cbz";
import { Player } from "@panelwalker/player";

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

// Connect your own input, or use `attachInput` with a `Reader`. Before the
// first resize, next() only changes the starting step.
canvas.addEventListener("click", () => player.next());

// Later:
observer.disconnect();
player.destroy();
await cbz.close();
```

`PageSource` is `{ readPage(file: string): Promise<Blob> }`. `Cbz.readPage` accepts a page's path, which is the file name the walkthrough uses, so the adapter is one line.

The demo page also watches `matchMedia("(resolution: <ratio>dppx)")`, because a change of `devicePixelRatio` alone (for example a move to another display) does not fire a `ResizeObserver`.

## API

### `new Player(options)`

| Option         | Default                                    | Meaning                                                                                                          |
| -------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `canvas`       | required                                   | The canvas to draw on. Needs a 2D context.                                                                       |
| `walkthrough`  | required                                   | A parsed `Walkthrough` from `@panelwalker/format`. It is not validated again.                                    |
| `source`       | required                                   | The `PageSource` that supplies page images.                                                                      |
| `onEvent`      | none                                       | Called with each `PlayerEvent`.                                                                                  |
| `startIndex`   | `0`                                        | Index of the first step to show.                                                                                 |
| `missingFiles` | none                                       | Page files absent from the archive. Views that use them are skipped.                                             |
| `unmeasured`   | none                                       | Page files whose size in the walkthrough is a stand-in. They count as loading until `setPageSize` or `failPage`. |
| `easing`       | ease-in-out cubic (`easeInOutCubic`)       | Maps progress 0..1 to eased progress.                                                                            |
| `padding`      | `0.04`                                     | Margin around the fitted box, as a fraction of the viewport's shorter side.                                      |
| `animate`      | `true`                                     | `false` cuts every move between steps. Can be set later, as can `stepMs` and `padding`.                          |
| `stepMs`       | `null`                                     | Time of every move between steps, in ms, instead of the walkthrough's; `0` cuts.                                 |
| `neighbours`   | `1`                                        | Views to keep decoded on each side of the current one.                                                           |
| `maxPixels`    | `8000000`                                  | Cap on width x height of one decoded page.                                                                       |
| `renderer`     | `CanvasRenderer` on `canvas`               | Any `Renderer`. For tests or another backend.                                                                    |
| `decode`       | `decodeInWorker`                           | Turns a page's `Blob` and a size request into an `ImageBitmap`.                                                  |
| `clock`        | `performance.now`, `requestAnimationFrame` | A `Clock`: `now()`, `requestFrame(cb)`, `cancelFrame(id)`.                                                       |

Steps come from the walkthrough (spec section 7): a cell, a `full` cell, or a full-view step added by `showFullPage`. Views that use a page the walkthrough does not list, or a page in `missingFiles`, produce no steps. A cell that cannot be played is skipped, as the spec says for invalid cells (sections 6.2 and 9.2): a polygon with fewer than 3 distinct points, or a cell whose box has no width and no height. "Distinct" follows `alignPolygons`: points closer than 1e-9 of the outline's larger side count as one. A collinear polygon with 3 distinct points is kept. The `showFullPage` rules then apply to the cells that remain, `cellIndex` stays the index in the view's original `cells`, and a view whose cells are all skipped gives one full-view step. The constructor throws `RangeError` if `startIndex` is not a step index. A walkthrough with no playable step is allowed: the player then does nothing.

The duration of a transition comes from the walkthrough (`transitionMs`, 400 ms by default). Mode switches have their own duration, `Reader`'s `modeSwitchMs`, not this.

### Methods

- `resize(width, height, pixelRatio)`: sets the drawing size in CSS pixels. See "Size" below.
- `next()`, `previous()`: move one step from the step being waited for or shown. At the first or last step they emit `boundary`.
- `goTo(index)`: moves to a step. Throws `RangeError` if `index` is not a step index.
- `restingTransform()`: the camera on screen at rest, as a `ViewTransform`, or `null` while a transition runs, before the first step is shown, or while hidden. It follows the reader's zoom. It is a snapshot: ask again after `camera-settled`.
- `replaceWalkthrough(walkthrough, stepIndex)`: replaces the walkthrough and shows step `stepIndex` of it at once, with no transition and no page reload (pages are kept by file). Emits `camera-settled`. With nothing shown yet, only the steps are replaced. Throws `RangeError` if `stepIndex` is not a step index of the new steps; nothing changes then.
- `setPageSize(file, size)`, `failPage(file, cause)`: give an `unmeasured` page its real size, so it can load, or mark it as failed, so it is skipped. What is on screen does not change. Only for walkthroughs of whole pages, one per view.
- `destroy()`: cancels the pending frame, closes every decoded page and stops all events. Calls after it do nothing.

### `ViewTransform`

What `restingTransform()` returns, in CSS px from the canvas's top-left:

- `viewToScreen(point)`: maps a point in the shown step's view space to screen.
- `screenToView(point)`: maps a screen point to the shown step's view space. Neither checks the point against the view's extent.
- `zoom`: screen pixels per view unit.

It stays valid until the next `camera-moving` or `camera-settled` event.

### Getters

- `steps`: the step list, `readonly Step[]`.
- `index`: the step shown or being moved to; `null` until the first step is shown. During a transition it is already the target.
- `target`: the step playback is heading for: the one it waits for, else the one shown or moved to. `null` if there are no steps, or every candidate for the first step failed and nothing is shown.
- `loading`: whether the player is waiting for the pages of its target.

### Events

`onEvent` receives a `PlayerEvent`:

- `{ type: "step", index, step }`: playback starts moving to a step, or shows the first one. It fires when the transition starts, not when it ends. For the end of a transition, see `camera-settled`.
- `{ type: "loading", loading, index }`: started or stopped waiting for the pages of step `index`.
- `{ type: "error", viewIndex, file, cause }`: a view was skipped because a page failed to load. `viewIndex` is the index in `walkthrough.views`.
- `{ type: "boundary", edge: "start" | "end" }`: the reader tried to go past the first or last step, or nothing playable is left in the direction of travel.
- `{ type: "camera-moving" }`: the camera starts to move (a transition, or a zoom or pan). Fires once until the next `camera-settled`.
- `{ type: "camera-settled" }`: the camera is at rest, after a load, a transition, a jump, a zoom or pan, a real resize or `replaceWalkthrough`. Fires once until the next `camera-moving`.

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

Resizing a large page blocks the thread it runs on (about 100 ms on a phone), so the default decoder, `decodeInWorker`, does it in a worker. All players share one worker, started on the first decode. If it cannot start or breaks, pages are decoded on the main thread instead: they still appear, but turning pages can drop frames. A single page the worker cannot decode is also tried on the main thread before it fails. The worker is a separate file, loaded with `new Worker(new URL("./decode-worker.js", import.meta.url), { type: "module" })`, so the bundler has to support that form (Vite does).

If the browser does not support the resize options of `createImageBitmap`, the default decoder decodes the page at its file size, and the cap does not apply. Pass `decode` to change this.

### Drawing

Frames are drawn only while something changes: while a transition runs, after a resize, when the first step shows, and when a page the reader is looking at arrives or is replaced by a larger one. At rest the player draws nothing and holds no frame callback.

Callbacks may call any method. Events are queued while the player changes state and delivered in order once it is consistent. A call from inside `onEvent` returns at once, and the outer loop delivers the events it queued. If `onEvent` throws, the remaining events are still delivered and the first error is rethrown at the end of the call that was delivering them.

## How it is built

Each part is a separate module and is exported, so it can be used or tested alone.

- **Steps** (`buildSteps`): turns a walkthrough into a flat list of steps. Each step has the view's layout, the bounds the camera fits, the mask polygon, the background, and the transition duration. All steps of one view share the same view object, so a view change is a change of identity. Settings cascade cell, view, walkthrough defaults, spec defaults.
- **Transitions** (`startTransition`, `frameAt`, `stepFrame`, `resizeTransition`): a transition is prepared once, with the cameras fitted and the masks aligned with `alignPolygons` from `@panelwalker/geometry`. `frameAt(transition, elapsedMs)` then gives a frame: camera, mask, background and page layers. A view change cross-fades the page images, with at most 4 layers at once (see Memory); the background color mixes per channel in sRGB.
- **Renderer** (`Renderer`, `CanvasRenderer`): paints a given frame and makes no playback decisions. It fills the background, draws the page layers, then paints the background over everything outside the mask. It does this with a filled path rather than `clip()`, so the mask edge is anti-aliased. Each page image is stretched to its page's rectangle, so a smaller decoded page still lines up. Another renderer, such as WebGL, can implement the same interface.
- **Page plan and cache** (`planPages`, `PageCache`): the plan lists the pages to have and the size to decode each at. The cache loads them with limited concurrency, upgrades pages that need a larger size, and closes pages that are no longer wanted or kept.
- **Player** (`Player`): holds the state (the step at rest or the transition running, the pending target, the size), reacts to page results, and runs the frame loop.

### Zoom, center and mask

The zoom is blended by ratio: `zoom(e) = z0 * (z1 / z0) ^ e`, where `e` is the eased progress. This zooms by the same factor in each equal slice of time. A linear zoom would seem fast at the start of a zoom-in and slow at the end.

The center and the mask do not use `e` directly. They use the position `s` where `1 / zoom` is linear. The visible rectangle has corners at `center ± viewport / (2 * zoom)`. With this `s`, those corners move in straight lines, at the same rate as the points of the mask. A mask that is inside the visible area at both ends then stays inside it for the whole transition, so the clip never slides off the screen. If the zoom does not change, `s` equals `e`.

## Demo and benchmark

The demo is a development page in the viewer app. It is not part of the production build.

```sh
pnpm --filter @panelwalker/viewer dev
```

Open `http://localhost:5174/player-demo.html`. To open it on a phone on the same network, start the server with `pnpm --filter @panelwalker/viewer dev --host` and use the computer's address.

The demo uses a `Reader` and `attachInput`. It plays a generated sample book (left to right or right to left) or a CBZ you open from disk; the file stays in the browser. A CBZ with no usable walkthrough opens in page mode. Move with Prev, Next, the arrow keys, taps in the tap zones, or swipes; double-tap a cell to switch between guided and page mode (animated, unless the system asks for reduced motion), or to return to the fit when zoomed. The Guided and Page buttons switch mode (Guided is disabled when the book cannot be guided). Auto plays on its own. Under Settings you can override the transition duration for every guided step, choose the tap-zone layout (thirds, two Ls, narrow centre, top and bottom), draw the zones over the page, and turn double-tap off or change its delay. A tap in a menu zone only shows a message. The time `load` and `setMode` took is shown under the controls.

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
- Page mode shows one page per step. Two pages that form a spread are not shown together.
- The tap zones are fixed while input is attached; changing them means attaching again.
