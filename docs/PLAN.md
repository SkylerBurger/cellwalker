# cellwalker — High-Level Plan

## Vision

An open-source, cell-by-cell ("guided view") comic reader for **CBZ** files.

- An **editor** lets you open a CBZ, draw cell boundaries (box or polygon) on single pages or two-page spreads, set their reading order, preview the result, and save it.
- The guide (a **walkthrough**) is stored **inside the CBZ** next to the page images. The comic stays a normal CBZ: any reader still opens it, and a cellwalker-aware viewer checks for the walkthrough and uses it when present.
- A **viewer** plays the walkthrough back: each cell is cropped to its boundary, surrounded by a background color, and zoomed to fit the screen. Moving to the next cell animates the camera (pan + zoom) _and_ morphs the crop shape into the next cell's shape.
- It should run in many environments: web first, then mobile and desktop.

## Guiding Principles

1. **The file format is the product.** A small, versioned, documented JSON spec means anyone can write a viewer in any language. The apps are reference implementations.
2. **Never break the CBZ.** Adding a walkthrough only adds one entry. The CBZ's pages change only when the author asks: reordering them changes only their file names, inserting a blank page adds one image, and deleting a page leaves out that page's image. Every other page image and all other files (e.g. `ComicInfo.xml`) are always kept byte for byte.
3. **Resolution independent.** All geometry uses normalized coordinates, so re-compressed or resized scans still line up.
4. **One shared core, thin shells.** Parsing, geometry, and playback live in a platform-neutral library; the editor, viewer, and future mobile/desktop apps are thin shells around it.

## Architecture

A TypeScript monorepo (pnpm workspaces + Vite + Vitest):

```
cellwalker/
├── packages/
│   ├── format/   # Walkthrough JSON schema, types, validation, parse/serialize
│   ├── cbz/      # Read pages from a CBZ; read/write the walkthrough entry
│   ├── geometry/ # Polygons, bounds, view/spread coordinate math, polygon morphing
│   └── player/   # Playback engine: camera + mask animation, renders to <canvas>
├── apps/
│   ├── editor/   # Web app: authoring + built-in preview (uses player)
│   ├── mobile/   # Capacitor shell around the viewer (Android)
│   └── viewer/   # Installable offline PWA reader: opens a CBZ, plays it (guided or page mode)
└── docs/
    ├── PLAN.md
    ├── desktop-spike.md        # Whether to ship desktop apps (CW-118)
    ├── editor-ui-spike.md      # The editor layout to build next (CW-75)
    ├── mobile-spike.md         # What it takes to ship on phones (CW-18)
    └── walkthrough-format.md   # The spec
```

**Why two apps:** the editor includes the player for previews, so it can view too. A separate, small viewer keeps the reading experience fast and becomes the base for mobile builds. Both share `player`, so playback looks the same in each.

**App frameworks:**

- **Editor: React.** The framework only drives the editor's chrome (toolbar, page strip, cell list, settings, overlays); playback and geometry stay in the framework-free packages. React was chosen because issues are meant to be handed to any developer or agent, and it is the most widely known, and because it has mature tools for the editor's needs (e.g. dnd-kit for reordering cells, well-known undo/redo state patterns). Svelte's main advantage, a smaller and faster bundle, matters least for a desktop authoring tool.
- **Viewer: plain TypeScript, no UI framework.** It is mostly a full-screen canvas with tap/swipe zones, so a thin shell around `player` keeps the PWA small and fast and keeps the Capacitor wrapper simple. The viewer has a 62 KB gzip bundle budget (JS + CSS, checked by `pnpm size` in CI). To stay small, `format` uses `zod/mini` with Zod's English messages loaded, and `cbz` keeps writing apart from reading: `openCbz` is read-only, and only the editor uses `openWritableCbz`, which brings in the ZIP writer.

**Rendering:** the player draws with **Canvas 2D** behind a small `Renderer` interface, so a WebGL renderer can be added later without changing playback logic. Canvas 2D holds 60 fps with real comics on a desktop, a high-end phone and a 2022 phone (see `packages/player/README.md`). WebGL is only worth it for effects like feathered mask edges, or if a slower target device cannot keep up.

**Large files:** the `cbz` package reads lazily. It reads the ZIP's central directory, then pulls single pages on demand (`File`/`Blob` slices are lazy), so a large comic is never fully loaded into memory. Stored (uncompressed) pages skip zip.js's stream pipeline: `readPageSize` slices just the image header out of the archive (a few KiB) and `readPage` reads the data range in one go and checks the CRC itself ([#25](https://github.com/SkylerBurger/cellwalker/issues/25)). Writing a walkthrough copies every other entry raw (no recompression) and hashes pages one at a time. The player keeps only the pages of the current view and the views next to it decoded, as `ImageBitmap`s. Each is decoded at the size the closest zoom needs in device pixels, never above the page's own size or 8 megapixels (about 32 MB).

**Multi-platform path:**

- Web: editor + viewer. The viewer is an installable PWA that works offline after the first visit (the service worker precaches the app shell only) and opens local files by picker, drag and drop, or OS "Open with" (desktop Chromium). It remembers the reading position per book in `localStorage`. A toolbar button, or `F`, enters fullscreen and hides the toolbar. `cbz` reads zips through zip.js's `zip-core-custom` entry, so deflate relies on the native `DecompressionStream`/`CompressionStream` (all current browsers, no fallback); pages must be stored or Deflate, not Deflate64 ([#50](https://github.com/SkylerBurger/cellwalker/issues/50)). The editor is installable too, with its own name and icon, and works offline. It also opens `.cbz` files through "Open with". Unlike the viewer, it never reloads itself for an update: a banner offers it, and only when nothing is unsaved ([#124](https://github.com/SkylerBurger/cellwalker/issues/124)). Hosting only needs Vite `base`, with the two apps at sibling paths so that neither is in the other's scope ([#47](https://github.com/SkylerBurger/cellwalker/issues/47)).
- Mobile: `apps/mobile` wraps the viewer with Capacitor (reuses the web code). Android works with the plain file input; iOS is untested. See [mobile-spike.md](mobile-spike.md). Native apps later can use the spec directly.
- Desktop: the web apps, installed from the browser. No desktop wrapper is planned; a Tauri prototype worked on Windows but added too little to be worth its upkeep. See [desktop-spike.md](desktop-spike.md) for when to look again.

## Walkthrough File Format

The full spec is [walkthrough-format.md](walkthrough-format.md) (v0.1). Key decisions:

- **Location:** `walkthrough.json` at the root of the CBZ. An optional sidecar `<comic>.walkthrough.json` next to the CBZ is allowed; the embedded file wins if both exist.
- **Structure:** an ordered list of **views** (a single page or a two-page spread), each holding its ordered **cells**. Views with no cells (covers, splash pages) are shown as a full page.
- **Coordinates:** per view, pages scaled to height 1 and placed side by side, x running left to right on screen. A cell that crosses the gutter is just a polygon in spread space.
- **Shapes:** `rect`, simple `polygon`, and `full` (the whole view, for a full-page step between cells). Holes and curves come after the MVP; future shape types carry a bounding box so older readers can fall back to it.
- **Settings:** `background` and `transitionMs` cascade cell → view → book; `showFullPage` (before/after/both) is set per book or per view.
- **Page fingerprints:** pages matched by filename; a size/hash mismatch shows a "may be misaligned" warning but keeps playing; a missing page skips its views.
- **Versioning:** `major.minor`; minor versions only add things and readers ignore what they don't know; a newer major version falls back to page mode.

## Playback Model

- **Camera:** each cell has a target camera (center + zoom) that fits the cell's bounding box to the screen with padding. Zoom is screen pixels per view unit and padding is in screen pixels (`fitBounds` in `@cellwalker/geometry`); the player's padding is 4% of the screen's shorter side by default. Transitions ease between cameras. Zoom is blended by ratio, and the center and mask follow the path along which the visible rectangle's corners move in straight lines, so the mask stays inside the visible area. The reader can zoom the comic from the step's fit camera up to 5x. The view stays inside the area visible at fit, so zooming out stops at the fitted panel (the guided mask stays) and panning stops at its edges; in page mode that area is the page. Zoom resets on any step, page or mode change and on resize; a step change while zoomed eases from the zoomed camera. While zoomed, the current view's pages are decoded larger once the gesture settles, within the source size and the pixel cap.
- **Mask morph:** the current and next shapes are aligned once per transition into matched point lists, then interpolated at the same time as the camera. Shapes with the same number of corners pair them directly; otherwise the outlines are matched by arc length, keeping every corner of both. Winding and start points are aligned to keep twisting low. Everything outside the mask is filled with the background color.
- **Page/view changes:** going to a cell on a new view cross-fades the image underneath. "Show full page" adds a whole-view step before and/or after that view's cells, and a `full` cell shows the whole view between cells.
- **Input:** tap/click zones (previous, menu and next; thirds by default), arrow keys, swipe; a toggle to switch between guided and plain page mode. The viewer's settings offer three zone layouts with a resizable menu zone; right-to-left books mirror the layout unless the reader gives them their own. Readers cannot draw zones. Two-finger pinch zooms about the fingers and pans with them; while zoomed, a drag pans and never turns the page, and a short tap still uses the tap zones. The mouse wheel (and a trackpad pinch, which arrives as Ctrl+wheel) zooms at the cursor. The canvas uses `touch-action: none`, so the browser does not zoom the page from the comic; while the page itself is browser-zoomed the browser keeps pinch and pan, so browser zoom stays available. Double-tap (`attachInput`'s `doubleTap` option): zoomed in, in either mode, it goes back to the mode's fit (page fit, or the current cell's fit). At fit in page mode, a double-tap on a cell starts guided mode at that cell (overlapping cells: the first in reading order); at fit in guided mode, one inside the current cell switches to page mode on its page. Taps over a cell, including the next/previous zones, wait 250 ms for a possible second tap; taps off every cell stay instant, and `doubleTap: { enabled, delay }` turns the wait off or tunes it. Every page/guided switch (`setMode` or double-tap) animates: the camera zooms between the page and the landing cell in the guided view's space (a page-slice step) while the mask morphs between the page rectangle and the cell shape, over `modeSwitchMs` (Reader option and setter, default 400; 0 is a cut). Moves asked during guided to page are applied in page mode afterwards, switching back reverses smoothly, and double-taps are ignored while anything moves. The unzoom double-tap eases back to fit over the same time. The player does not read `prefers-reduced-motion`; the host passes `modeSwitchMs: 0`. Double-tap to zoom ([#52](https://github.com/SkylerBurger/cellwalker/issues/52)) was dropped in favour of this.
- **Jump to a page** (CW-104): the viewer's position readout counts pages in both modes. Tapping it, or pressing `G`, opens a "Go to page" dialog. `Reader.goToPage` works in both modes; in guided mode it goes to the page's first step. A number that is out of range, or a page in no view, gives a message and changes nothing, as in the editor.
- **Fallback:** a CBZ with no walkthrough opens in normal page-by-page mode.

## Editor Features

This is the editor as it works today: tools in a rail beside the canvas, rare actions in a menu, and one tabbed side panel. See [editor-ui-spike.md](editor-ui-spike.md) for the layout and what is left to build.

- Open a CBZ with the file picker or by dropping it on the window. An existing walkthrough is loaded, with notices for ignored parts, duplicates, missing pages and size mismatches; an unusable one is replaced by a new walkthrough.
- **Thumbnail strip:** one item per view in reading order, labelled single, wide or pair. Pages in no view are dimmed at their place in the archive, with an "Add as view" action. Captions give page numbers; the side panel's View tab lists the selected view's pages with their file names. A missing page has no number, so its caption is its file name.
- **Edit pages** (CW-105): a toggle at the top of the strip shows the controls that change the CBZ's own pages: the reorder grips, "Insert blank page…" and the trash button on each page (CW-110). It is off for each book, and turning it off keeps the changes. Everything outside it only changes the walkthrough.
- **Page order** (CW-65): in Edit pages mode, drag an item's grip in the strip to reorder pages, by pointer or keyboard (the same keys as the cell list). A drop is one edit. A view moves whole with its cells, so a spread is split first to move one of its pages. Unused pages move too and stay unused. The order is kept next to the walkthrough, in undo history and drafts. Hiding the panel or leaving the mode cancels a drag.
- **Blank pages** (CW-105): a dialog inserts a white or black page before or after the selected view, as its own view, in the size of the nearest single or wide page. It is one undo step and changes no other view. Until it is saved, the editor keeps only its color and size (in drafts too) and draws it when needed. The store remembers every blank page inserted in the session, and only those and deleted pages may be left out of the page order, so no other page of the comic can get lost.
- **Deleting pages** (CW-110): the trash button on a strip item deletes a page that is alone in its view, with the view and its cells, or a page that is not in the walkthrough. A spread has to be split first, and the comic's last page can't be deleted. It always asks, and says how many cells go. It is one undo step, also after a save: that leaves the image out of the file, so the editor keeps the image while the book is open (and in a draft that still shows the page). If the image is damaged or too large to read, the undo steps that need it go at that save, with a notice.
- **Canvas:** SVG in view coordinates, with the camera as a transform. Scroll pans, Ctrl+scroll or pinch zooms at the cursor, Space+drag or middle-drag pans; plain drag is kept for the drawing tools.
- **Views:** pair a page with the next, split a spread, and set the reading direction (LTR or RTL) for the book. Auto-pair re-pairs the whole book, with an adjustable number of single pages before the first pair (for two covers, or a blank page added or removed) and a preview. Wide pages stay single.
- **Cells follow the artwork** when views are paired, split or change direction. Cells that cross the gutter (beyond a small rounding tolerance) can't survive a split or a direction change, and unknown shape types can't be moved, so the editor says how many would be removed and asks first. A paired cell keeps its own view's effective background and transition time, and a page with no cells gets a full-page cell when its partner has cells, so playback does not skip it. View settings that can't be carried over (a different full-page setting, custom fields) are counted and confirmed the same way.
- **State:** a Zustand store holds the open book, walkthrough and selection; the edit rules are pure functions outside it.
- Tools: **box** (drag to draw) and **polygon** (click to add points; closes when you click the first point or press Enter; Esc cancels, Backspace removes the last point; the header has buttons for these while a polygon is being drawn). Holding Shift locks movement to horizontal or vertical: the next polygon point lines up with the last one, and pressing Shift partway through a box drag holds the corner where it is, then lets it move only in the direction of the next movement until Shift is released. **Select** moves shapes, resizes boxes by their handles, and drags polygon vertices; Delete removes the selected cell. V, B and P switch tools, and a new cell is selected while its tool stays active. Shapes stay inside the view and may cross a spread's gutter. The walkthrough never holds a self-crossing polygon: a point that would cross can't be placed, and a dragged vertex stops at the last position that doesn't. Overlapping cells are allowed: the selected cell's outline is drawn above the others, so it stays visible and a lower cell can be dragged once selected, and clicking (no drag) the selected cell again selects the next cell down the stack under the pointer, wrapping back to the top (`full` cells are not in the stack). `full` and unknown shapes can be selected and deleted but not moved. Each gesture is one edit, applied on release. An "insert full-page step" action adds a `full` cell.
- **Cell order:** each cell shows its reading-order number in a badge at the top-left of its bounding box, at a constant screen size; a badge that would overlap an earlier one is nudged right, in cell order; the selected cell's badge is highlighted. Badge looks follow the user's preferences (see Preferences). A right-hand cell list shows the cells in reading order with number and shape label. Click a row to select the shape (and the selected shape highlights its row). Drag the grip to reorder, by pointer or keyboard (Space to pick up, arrows to move, Space/Enter to drop, Esc to cancel); a drop is one edit. The duplicate button (or Ctrl/⌘+D) copies a cell: the copy exactly covers the original, comes right after it, and is selected in the select tool, ready to stretch. × deletes a cell at once, with no confirmation; undo is the safety net (one step brings the cell back with its id, shape and place in the order). New cells go at the end.
- **Cell ids:** every cell gets a stable `id` in the editor (`c-` plus 8 base36 characters). New cells get one when added; opening a book fills missing ids and re-ids later duplicates (not counted as an edit). Saved files therefore carry cell ids.
- **Settings** (CW-15): background color, full-page before/after, transition speed, book-wide with per-view overrides ("Inherit from book" clears an override).
- **Preview** (CW-15): a full-window overlay with the shared player, starting at the selected cell.
- **Preview editing** (CW-44): an "Edit shape" toggle (off on every open) in guided mode lets you drag polygon vertices or box handles on the playing cell. Each drag commits once on release as one undo step and the preview snaps to the cell's new framing. Handles hide while the camera moves. While editing, the toggle reads "Done" and Close is hidden; Esc cancels a drag, then leaves edit mode, then closes Preview. The player supports it with `restingTransform`, `camera-moving`/`camera-settled` events and `replaceWalkthrough`.
- **Save** (CW-15, CW-98): writes `walkthrough.json` into the CBZ. Where the browser has the system's save window (desktop Chromium), the first save asks for a file, later saves write to it, and "Save as…" asks again; elsewhere the file is downloaded under the original name (CW-98). The CBZ is built before the window opens, because picking an existing file empties it, and the book is read from a private copy, so the original can be overwritten. Duplicate view ids, cell ids and page entries are repaired on open with a notice, so they don't block saving; listed pages missing from the CBZ are kept as they are. If the author reordered pages, Save also renames the page files so that they sort in the new order, for page mode and other readers (CW-65). The existing names are reused, each page keeps its extension, and plain numbers are the fallback if those names would clash or sort wrongly. The editor then goes on with the saved copy, with undo history and drafts carried over to the new names. `ComicInfo.xml` is not updated, so page positions in it can be wrong after a reorder, an insert or a delete (#108). Inserted blank pages are saved as PNGs named to sort between their neighbors, and a saved one that is then undone is left out by the next save (CW-105). Deleted pages are left out, and the names of the others stay (CW-110). Import/Export JSON loads and saves the walkthrough on its own (export asks where each time, or downloads); import follows the open path and asks first if there are unsaved edits.
- **Autosave** (CW-15): drafts in IndexedDB keyed by a fingerprint of the CBZ's page list; a Restore/Discard banner appears on open and the draft is deleted after Save.
- **Undo/redo** (CW-17): every edit goes through one `applyEdit`, which records it as before/after snapshots (the walkthrough and page order, plus the selected view and cell) in an in-memory history of up to 100 steps. Undo and redo both jump to the view and selection where the edit happened, so the change is always on screen. Opening a book, importing JSON or restoring a draft clears the history. Undo and redo are off while a polygon is being drawn, because they could drop it for good. Undo and Redo buttons in the header cover touch screens.
- **Preferences** (CW-39): a dialog opened from the header's menu, for choices that belong to the user rather than the book. They are kept in the browser's `localStorage`, apply to every book, and stay out of the walkthrough and undo history. Cell badges can be hidden, sized (small, the default, medium or large), shown in high contrast (black and white, with the selected badge inverted), or given custom colors for normal and selected badges. On a custom color the number is black or white, whichever contrasts more (at least 4.5:1). High contrast overrides custom colors and does not follow the OS setting.
- **Hidden panels** (CW-84): header buttons hide and show the pages panel and the side panel, to make room for a larger page. The choice is saved with the preferences. While the pages panel is hidden, the header shows Previous view, "View 2 of 4" and Next view.
- **Jump to a page** (CW-103): the header always shows "Page 12 of 240" (12–13 for a spread), and typing a page number there goes to the view with that page. If several views have the page, the selected one wins, else the first. A number that is out of range, or a page in no view, gives a message and changes nothing. In narrower windows the field hides while a polygon is being drawn.
- **Thumbnail grid** (CW-112): a header button, or `T`, opens a near-fullscreen dialog with one large thumbnail per view, to find a page by eye. It starts at the selected view. The arrow keys, Home, End, PageUp and PageDown move through it without changing the selection; Enter, Space or a click goes to the view, and Esc changes nothing. Pages in no view are dimmed at their place and can't be picked. Right-to-left books fill the rows from the right. Thumbnails load near the visible area only, and the grid and the strip share one cache. Editing pages stays in the strip.
- **Resizable panels** (CW-101): drag the inner edge of the pages panel or the side panel to set its width, or focus the edge and use Left and Right, Home (narrowest) and End (widest). A double click goes back to the default. Each panel takes at most 30% of the window. Widths are saved with the preferences, and thumbnails grow and shrink with the pages panel.
- **Fullscreen** (CW-123): a header button, or `F`, puts the whole page in fullscreen, so menus and dialogs still show. Preview has its own button, and `F` works there too. Where the browser has the Keyboard Lock API (desktop Chromium, which asks for permission), Esc stays with the editor and holding it leaves fullscreen; elsewhere Esc leaves fullscreen. The button is hidden where the browser has no fullscreen, and in narrow windows while a polygon is being drawn.
- **Keyboard shortcuts** (CW-17): Ctrl/⌘+Z undo; Ctrl/⌘+Shift+Z or Ctrl+Y redo; V, B and P tools; PageUp/PageDown previous/next view; G goes to the page number field; T opens the thumbnail grid; F enters or leaves fullscreen; Ctrl/⌘+D duplicates the selected cell; Delete or Backspace deletes it; Enter closes the polygon being drawn, or opens the preview when there is none; ? shows a help dialog listing every shortcut. One keymap table drives both the key handler and the help dialog. Shortcuts stand down in text fields, in modals and during a canvas drag; in the cell list only undo, redo, duplicate and fullscreen apply. The canvas keeps its own zoom, pan, Esc and polygon-Backspace keys.

## Milestones

| #     | Milestone          | Outcome                                                                          |
| ----- | ------------------ | -------------------------------------------------------------------------------- |
| M0    | Foundation         | Monorepo, CI, lint/test, format spec v0.1 written                                |
| M1    | Format & CBZ I/O   | Load pages from a CBZ; read/validate/write `walkthrough.json`                    |
| M2    | Player             | Camera + mask-morph playback working in a demo page                              |
| M3    | Editor MVP         | Draw box/polygon cells, order them, preview, save into CBZ                       |
| M4    | Viewer MVP         | Light PWA that opens a CBZ and plays its walkthrough (or falls back to pages)    |
| M5    | Polish & Platforms | Spreads/cross-page polish, undo/redo, Capacitor mobile build, installable editor |
| Later | Nice to have       | Auto-detect cell suggestions (CV), library/bookshelf, reading progress, CBR/EPUB |

## Open Questions

- Decided in CW-6: zip.js (lazy `BlobReader`) for `cbz`.
- Decided in CW-7: saving copies existing entries raw with zip.js `ZipWriter#appendZip` (no recompression, no hand-written ZIP writer), passing the archive comment to `close()` because `appendZip` does not copy it. The root entry is matched case-insensitively per spec 2.1 (the exact name is preferred if several exist), every root variant is replaced on save by one lowercase `walkthrough.json`, and nested entries are copied untouched byte for byte. `writeWalkthrough` returns a `Blob`; streaming output is deferred. Save recomputes `sha256` for every listed page that is in the archive (a listed page missing from it is kept as it is, since CW-15), one page at a time to bound memory; `fingerprints: false` writes the walkthrough as given.
- Native file access on iOS without copying the whole CBZ. Android reads it lazily through the file input ([mobile-spike.md](mobile-spike.md)).

## License and Visibility

- MIT licensed.
- The repo stays private until the Viewer MVP (M4) ships, then goes public with a hosted demo, so people can read an example comic in the light viewer without loading the editor.

## Work Tracking

- Repo: https://github.com/SkylerBurger/cellwalker (private for now)
- Board: https://github.com/users/SkylerBurger/projects/5
- Ticket slugs: `CW-<issue #>`; branches `CW-<n>_<short-description>`
- Each issue has an area label (`area:*`), a milestone, and acceptance criteria, so it can be handed to any developer or agent on its own.
