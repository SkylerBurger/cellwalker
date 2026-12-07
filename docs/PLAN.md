# cellwalker — High-Level Plan

## Vision

An open-source, cell-by-cell ("guided view") comic reader for **CBZ** files.

- An **editor** lets you open a CBZ, draw cell boundaries (box or polygon) on single pages or two-page spreads, set their reading order, preview the result, and save it.
- The guide (a **walkthrough**) is stored **inside the CBZ** next to the page images. The comic stays a normal CBZ: any reader still opens it, and a cellwalker-aware viewer checks for the walkthrough and uses it when present.
- A **viewer** plays the walkthrough back: each cell is cropped to its boundary, surrounded by a background color, and zoomed to fit the screen. Moving to the next cell animates the camera (pan + zoom) *and* morphs the crop shape into the next cell's shape.
- It should run in many environments: web first, then mobile and desktop.

## Guiding Principles

1. **The file format is the product.** A small, versioned, documented JSON spec means anyone can write a viewer in any language. The apps are reference implementations.
2. **Never break the CBZ.** Adding a walkthrough only adds one entry; page images and other files (e.g. `ComicInfo.xml`) are kept byte for byte.
3. **Resolution independent.** All geometry uses normalized coordinates, so re-compressed or resized scans still line up.
4. **One shared core, thin shells.** Parsing, geometry, and playback live in a platform-neutral library; the editor, viewer, and future mobile/desktop apps are thin shells around it.

## Architecture

A TypeScript monorepo (pnpm workspaces + Vite + Vitest):

```
cellwalker/
├── packages/
│   ├── format/   # Walkthrough JSON schema, types, validation, version migration
│   ├── cbz/      # Read pages from a CBZ; read/write the walkthrough entry
│   ├── geometry/ # Polygons, bounds, view/spread coordinate math, polygon morphing
│   └── player/   # Playback engine: camera + mask animation, renders to <canvas>
├── apps/
│   ├── editor/   # Web app: authoring + built-in preview (uses player)
│   └── viewer/   # Lightweight web app / PWA: playback only
└── docs/
    ├── PLAN.md
    └── walkthrough-format.md   # The spec
```

**Why two apps:** the editor includes the player for previews, so it can view too. A separate, small viewer keeps the reading experience fast and becomes the base for mobile builds. Both share `player`, so playback looks the same in each.

**Multi-platform path:**
- Web: editor + viewer (PWA, works offline, opens local files).
- Mobile: wrap the viewer with Capacitor first (reuses the web code). Native apps later can use the spec directly.
- Desktop: Tauri wrapper for the editor if file-system integration is needed.

## Walkthrough File Format (draft direction)

- Location: `walkthrough.json` at the root of the CBZ (single file, simplest for every reader to find). Name and location to be finalized in the spec ticket.
- Sketch:

```jsonc
{
  "format": "cellwalker",
  "version": "0.1",
  "readingDirection": "ltr",            // or "rtl" (manga)
  "defaults": {
    "background": "#000000",
    "showFullPage": "none",             // "none" | "before" | "after" | "both"
    "transitionMs": 450
  },
  "pages": [                            // fingerprints so mismatched CBZs are detected
    { "file": "001.jpg", "width": 1988, "height": 3056, "sha256": "…" }
  ],
  "views": [                            // a single page or a two-page spread
    { "id": "v1", "pages": ["001.jpg"] },
    { "id": "v2", "pages": ["002.jpg", "003.jpg"], "showFullPage": "both" }
  ],
  "cells": [                            // ordered: this array IS the reading order
    { "view": "v1", "shape": { "type": "rect", "x": 0.05, "y": 0.04, "w": 0.9, "h": 0.3 } },
    { "view": "v2", "shape": { "type": "polygon", "points": [[0.1,0.1],[1.6,0.1],[1.5,0.5],[0.1,0.45]] } }
  ]
}
```

- **Coordinates:** each view has its own coordinate space. Height is normalized to 1. In a spread, pages are scaled to the same height and placed side by side (order follows `readingDirection`). A cell that crosses the gutter is just a polygon in spread space, so **cross-page cells need nothing special.**
- `rect` is kept as its own shape type (rather than a 4-point polygon) because it is easier to edit and makes intent clear.
- Per-view and per-cell overrides (background, transition timing, full-page display) are allowed later without breaking v0.1 readers.

## Playback Model

- **Camera:** each cell has a target camera (center + zoom) that fits the cell's bounding box to the screen with padding. Transitions ease between cameras.
- **Mask morph:** both the current and next shapes are resampled to the same number of points (resampled by arc length, with start points aligned to keep twisting low), then interpolated at the same time as the camera. Everything outside the mask is filled with the background color.
- **Page/view changes:** going to a cell on a new view cross-fades the image underneath. "Show full page" adds a whole-view step before and/or after that view's cells.
- **Input:** tap/click left and right zones, arrow keys, swipe; a toggle to switch between guided and plain page mode.
- **Fallback:** a CBZ with no walkthrough opens in normal page-by-page mode.

## Editor Features

- Open a CBZ; thumbnail strip of pages; single-page or spread view (choose which pages pair up, and RTL).
- Tools: **box** (drag to draw) and **polygon** (click to add points; closes when you click the first point). Select, move, and resize shapes; drag vertices.
- Cell list: numbered overlays on the canvas; drag to reorder; delete.
- Settings: background color, full-page before/after, transition speed — book-wide with per-view overrides.
- Preview from any cell using the shared player.
- Save: writes `walkthrough.json` into the CBZ (download a new file on web; save in place on desktop later). Also import/export the JSON on its own.
- Undo/redo, keyboard shortcuts, autosave of work in progress (IndexedDB).

## Milestones

| # | Milestone | Outcome |
|---|-----------|---------|
| M0 | Foundation | Monorepo, CI, lint/test, format spec v0.1 written |
| M1 | Format & CBZ I/O | Load pages from a CBZ; read/validate/write `walkthrough.json` |
| M2 | Player | Camera + mask-morph playback working in a demo page |
| M3 | Editor MVP | Draw box/polygon cells, order them, preview, save into CBZ |
| M4 | Viewer MVP | Light PWA that opens a CBZ and plays its walkthrough (or falls back to pages) |
| M5 | Polish & Platforms | Spreads/cross-page polish, undo/redo, Capacitor mobile build, desktop wrapper |
| Later | Nice to have | Auto-detect cell suggestions (CV), library/bookshelf, reading progress, CBR/EPUB |

## Open Questions

- Final name/location of the walkthrough entry (`walkthrough.json` vs `cellwalker/walkthrough.json`), and whether to also allow a sidecar file next to the `.cbz` for read-only collections.
- UI framework for the editor (recommendation: React or Svelte; decide in the scaffold ticket).
- Rendering backend: Canvas 2D with `clip()` should be enough; use WebGL only if performance on mobile requires it.
- Large CBZs on mobile: stream/decode pages on demand instead of unzipping everything into memory.
- License: MIT proposed (repo starts private; switch to public when ready).

## Work Tracking

- Repo: https://github.com/SkylerBurger/cellwalker (private for now)
- Board: https://github.com/users/SkylerBurger/projects/5
- Ticket slugs: `CW-<issue #>`; branches `CW-<n>_<short-description>`
- Each issue has an area label (`area:*`), a milestone, and acceptance criteria, so it can be handed to any developer or agent on its own.
