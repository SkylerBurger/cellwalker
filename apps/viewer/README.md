# @panelwalker/viewer

The panelwalker viewer: a small, installable web app that opens a CBZ and plays its walkthrough cell by cell. It is plain TypeScript (no UI framework) around the shared player. See [docs/PLAN.md](../../docs/PLAN.md) for the plan and [docs/walkthrough-format.md](../../docs/walkthrough-format.md) for the file format.

**How to use it is in the [user guide](https://skylerburger.github.io/panelwalker/guide/viewer.html)**, whose source is [site/guide/viewer.html](../../site/guide/viewer.html). When a change affects what people see or do, update the guide in the same pull request: its text, and any [pictures and clips](../../scripts/guide-media/README.md) that show it. This file covers how the viewer works inside.

## Running it

From the repo root:

- `pnpm --filter @panelwalker/viewer dev` starts the dev server on port 5174 (`strictPort`, so it fails instead of moving to another port).
- `pnpm --filter @panelwalker/viewer build` type-checks and builds to `dist/`.
- `pnpm --filter @panelwalker/viewer preview` serves the build on port 4173.

The service worker is disabled in dev. To test offline and install behavior, build and then use the preview server.

## Opening books

Besides the file picker and drag and drop, a book can come from:

- **Open with**: once the app is installed, the OS can open `.cbz` files with it (`file_handlers` plus `launchQueue`). This works in desktop Chromium only.
- **Share menu**: once the app is installed from Chrome on Android, share a `.cbz` to it from another app (`share_target` plus `public/share-target.js` in the service worker). See [the spike](../../docs/share-target-spike.md).
- **Sample comic**: the "Try a sample comic" button on the start screen, or a link to the viewer ending in `?sample`. It downloads `public/sample.cbz`, which is not cached for offline use. Its source and copyright status are in `public/sample-credits.txt`.

While a book opens, a splash shows the name "panelwalker" and a spinner until the first page is on screen. A book picked up again further in shows its cover there for at least half a second, then the cover slides off the page like a page turn: to the left, or to the right in a right-to-left book. With motion off (see [Reading settings](#reading-settings)) it just goes. There is no cover if the page is ready before it. A book with a walkthrough opens in guided mode (one cell at a time). A book without one opens in page mode.

## Fullscreen

Entering hides the toolbar, and leaving puts it back as it was. The button is hidden where the browser has no fullscreen for pages, and in the Android app, whose web view cancels it.

## Reading position

The viewer remembers the mode and step for each book in `localStorage`, keyed by the CBZ's fingerprint. It keeps the 200 most recently read books. The position stays in that browser; it does not sync between browsers or devices.

## Theme

Dark is the default. The choice is saved in `localStorage` in that browser. It colors the app only: the comic's pages and the background around cells look the same in every theme.

A small script in `index.html` sets the saved theme before the first paint, so the page does not flash in another one. `src/theme.ts` does the same when the choice changes, and a test checks that the two match. In `style.css`, use `light-dark()` for new colors, or a variable if sepia needs a color of its own.

## Reading settings

Motion, speed between cells, and margins apply to every book and are saved together in `localStorage` in that browser (`src/reading-settings.ts`). A missing or damaged field gets its default. `main.ts` passes them to the player as `reader.animate`, `reader.stepMs` and `reader.padding`, which can change while a book is open.

- **Motion** is System by default: off if the device prefers reduced motion. The player does not read that setting itself. The loading spinner is CSS and follows the device only.
- **Speed between cells** is the walkthrough's own `transitionMs` by default. A reader can turn on one time of their own, 0 to 5000 ms (500 to start with), for every move between cells in guided mode; 0 cuts. It is kept while turned off. Typing nothing, or something that is not a number, brings back the last time. Without motion it has no effect, so its controls are disabled, with a note. The multiplier that earlier versions saved (`speed`) is ignored.
- **Margins** off sets the padding to 0 in both modes.

The longest time is in `index.html` and in `MAX_STEP_MS`; a test checks that the two match.

## Tap zones

The choice applies to every book at once and is saved in `localStorage` in that browser. If the saved data is missing or damaged, the viewer uses thirds. Every layout has a menu zone of at least 15% of the screen's width or height (both, for two Ls), so the toolbar can always be reached.

The dialog's markup is in `index.html`, which does not count toward the bundle budget.

## Offline and installing

The viewer is a PWA (vite-plugin-pwa, `generateSW`, `autoUpdate`). After the first visit it works offline: the service worker precaches the app shell only, never your comics. (A comic from the Share menu is stored just until the viewer has taken it.) The manifest uses a relative `start_url` and `scope`, so hosting under a sub-path only needs Vite's `base` set. Install it from the browser's install prompt or menu.

## Icons

The app icons come from `public/icon.svg`. The editor has its own icon, in `apps/editor/public/icon.svg`. To regenerate the PNGs after changing it:

```
pnpm --filter @panelwalker/viewer pwa-assets
```

The toolbar icons are [Lucide](https://lucide.dev) SVGs, copied into `index.html` to keep the bundle small. The chosen icons are listed in [the UI spike](../../docs/editor-ui-spike.md#icon-shopping-list).

## Licenses

The build ships two notices. Deploy both with the app.

- `lucide-license.txt`, from `public/`: the Lucide icons. Update it if you copy icons from a newer Lucide release.
- `third-party-licenses.md`, written by the build: every bundled npm package. It can't list Lucide, because the icons are copied in by hand.

## Bundle budget

`pnpm size` (from the repo root) checks the gzip size of the built JS and CSS in `dist/assets` against a budget of 63.1 KB. The service worker, HTML, icons and manifest are not counted. Run it after a build; CI does. The bundle is currently about 62 KB. Open books with `openCbz`, not `openWritableCbz`, which would bring in the ZIP writer.

## Browser support

Reading a CBZ needs the browser's native `DecompressionStream` (and `CompressionStream` in the shared cbz code), which every current browser has. There is no wasm or JS fallback for older browsers. Pages must be stored or Deflate-compressed (zip methods 0 and 8), which is what CBZ tools normally write. A page compressed with Deflate64 (method 9), which some archivers use for very large files, shows as a page that can't be displayed; [#50](https://github.com/SkylerBurger/panelwalker/issues/50) tracks a lazy-loaded fallback. Installing and "Open with" depend on the browser; "Open with" is desktop Chromium only.

## Demo pages

`player-demo.html` and `morph-demo.html` are dev-only pages for trying the player and shape morphing. They are served by the dev server and not included in the build.
