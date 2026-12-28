# @cellwalker/viewer

The cellwalker viewer: a small, installable web app that opens a CBZ and plays its walkthrough cell by cell. It is plain TypeScript (no UI framework) around the shared player. See [docs/PLAN.md](../../docs/PLAN.md) for the plan and [docs/walkthrough-format.md](../../docs/walkthrough-format.md) for the file format.

## Running it

From the repo root:

- `pnpm --filter @cellwalker/viewer dev` starts the dev server on port 5174 (`strictPort`, so it fails instead of moving to another port).
- `pnpm --filter @cellwalker/viewer build` type-checks and builds to `dist/`.
- `pnpm --filter @cellwalker/viewer preview` serves the build on port 4173.

The service worker is disabled in dev. To test offline and install behavior, build and then use the preview server.

## Opening books

- **File picker**: choose a `.cbz` file.
- **Drag and drop**: drop a `.cbz` onto the window.
- **Open with**: once the app is installed, the OS can open `.cbz` files with it (`file_handlers` plus `launchQueue`). This works in desktop Chromium only.
- **Share menu**: once the app is installed from Chrome on Android, share a `.cbz` to it from another app (`share_target` plus `public/share-target.js` in the service worker). See [the spike](../../docs/share-target-spike.md).
- **Sample comic**: the "Try a sample comic" button on the start screen, or a link to the viewer ending in `?sample`. It downloads `public/sample.cbz`, which is not cached for offline use. Its source and copyright status are in `public/sample-credits.txt`.

While a book opens, a splash shows the name "cellwalker" and a spinner until the first page is on screen. A book picked up again further in shows its cover there for at least half a second, then the cover slides off the page like a page turn: to the left, or to the right in a right-to-left book. With reduced motion it just goes. There is no cover if the page is ready before it. A book with a walkthrough opens in guided mode (one cell at a time). A book without one opens in page mode. A toggle switches between the two, and a readout shows the current page, in both modes.

## Go to a page

Tapping the position readout, or pressing `G`, opens a dialog that goes to a page by number. In guided mode it goes to the page's first step. A number that is out of range, or a page the guided view never shows, gives a message in the dialog and changes nothing.

## Fullscreen

The last button in the toolbar, or `F`, enters and leaves fullscreen while a book is open. Entering hides the toolbar, a tap on the menu zone shows it, and leaving puts it back as it was. Esc leaves fullscreen too, also while a dialog is open. The button is hidden where the browser has no fullscreen for pages, and in the Android app, whose web view cancels it.

## Reading position

The viewer remembers the mode and step for each book in `localStorage`, keyed by the CBZ's fingerprint. It keeps the 200 most recently read books. The position stays in that browser; it does not sync between browsers or devices.

## Theme

The sliders button in the toolbar opens the settings. **Theme** is System (follows the device), Light, Sepia or Dark, which is the default. It applies at once and is saved in `localStorage` in that browser. It colors the app only: the comic's pages and the background around cells look the same in every theme.

A small script in `index.html` sets the saved theme before the first paint, so the page does not flash in another one. `src/theme.ts` does the same when the choice changes, and a test checks that the two match. In `style.css`, use `light-dark()` for new colors, or a variable if sepia needs a color of its own.

## Tap zones

The settings also hold the tap zones: which parts of the screen go to the previous page or step, open the menu, or go to the next. There are three layouts (thirds, two Ls, top and bottom), and a slider sets the size of the menu zone. It shows the size as a percentage, so you can set up the same layout on another device. Right-to-left books use the same layout mirrored, unless you give them one of their own.

The choice applies to every book at once and is saved in `localStorage` in that browser. If the saved data is missing or damaged, the viewer uses thirds. Every layout has a menu zone of at least 15% of the screen's width or height (both, for two Ls), so the toolbar can always be reached.

The dialog's markup is in `index.html`, which does not count toward the bundle budget.

## Offline and installing

The viewer is a PWA (vite-plugin-pwa, `generateSW`, `autoUpdate`). After the first visit it works offline: the service worker precaches the app shell only, never your comics. (A comic from the Share menu is stored just until the viewer has taken it.) The manifest uses a relative `start_url` and `scope`, so hosting under a sub-path only needs Vite's `base` set. Install it from the browser's install prompt or menu.

## Icons

The app icons come from `public/icon.svg`. The editor has its own icon, in `apps/editor/public/icon.svg`. To regenerate the PNGs after changing it:

```
pnpm --filter @cellwalker/viewer pwa-assets
```

The toolbar icons are [Lucide](https://lucide.dev) SVGs, copied into `index.html` to keep the bundle small. The chosen icons are listed in [the UI spike](../../docs/editor-ui-spike.md#icon-shopping-list).

## Licenses

The build ships two notices. Deploy both with the app.

- `lucide-license.txt`, from `public/`: the Lucide icons. Update it if you copy icons from a newer Lucide release.
- `third-party-licenses.md`, written by the build: every bundled npm package. It can't list Lucide, because the icons are copied in by hand.

## Bundle budget

`pnpm size` (from the repo root) checks the gzip size of the built JS and CSS in `dist/assets` against a budget of 63 KB. The service worker, HTML, icons and manifest are not counted. Run it after a build; CI does. The bundle is currently about 62 KB. Open books with `openCbz`, not `openWritableCbz`, which would bring in the ZIP writer.

## Browser support

Reading a CBZ needs the browser's native `DecompressionStream` (and `CompressionStream` in the shared cbz code), which every current browser has. There is no wasm or JS fallback for older browsers. Pages must be stored or Deflate-compressed (zip methods 0 and 8), which is what CBZ tools normally write. A page compressed with Deflate64 (method 9), which some archivers use for very large files, shows as a page that can't be displayed; [#50](https://github.com/SkylerBurger/cellwalker/issues/50) tracks a lazy-loaded fallback. Installing and "Open with" depend on the browser; "Open with" is desktop Chromium only.

## Demo pages

`player-demo.html` and `morph-demo.html` are dev-only pages for trying the player and shape morphing. They are served by the dev server and not included in the build.
