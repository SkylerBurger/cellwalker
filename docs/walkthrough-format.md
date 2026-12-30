# Comic Walkthrough Format — v0.1

**Status:** Draft · **Format version:** `0.1`

This document specifies `walkthrough.json`, a file that guides a comic reader through a CBZ archive one cell (panel) at a time. It is written so that any reader, in any language, can be built from this document alone.

**License:** anyone may implement this format, in any software, including closed-source and paid software, without asking and without credit. This document and the [JSON Schema](../packages/format/schema/walkthrough-0.1.schema.json) are in the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The AGPL license of panelwalker's code does not apply to them, nor to `walkthrough.json` files.

The key words **MUST**, **MUST NOT**, **SHOULD**, **SHOULD NOT** and **MAY** are used as described in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

---

## 1. Overview

A walkthrough is an ordered list of **views**. A view is either a single page or a two-page spread. Each view holds an ordered list of **cells**, and each cell is a **shape** (a rectangle or polygon) drawn on that view.

A reader plays the walkthrough as a sequence of **steps**. At each step it shows one cell: the view's image is clipped to the cell's shape, everything outside the shape is filled with a background color, and the cell is zoomed to fit the screen. Moving to the next step animates the camera and morphs the clip shape from one cell into the next.

A CBZ with a walkthrough is still an ordinary CBZ. Readers that do not know this format ignore the extra file.

```
MyComic.cbz
├── 001.jpg
├── 002.jpg
├── …
├── ComicInfo.xml        (optional)
└── walkthrough.json     ← this format
```

---

## 2. Location and Discovery

### 2.1 Embedded file (primary)

- The walkthrough is stored as an entry named **`walkthrough.json`** at the **root** of the CBZ archive.
- Writers **MUST** use exactly this name, in lowercase, at the root.
- Readers **SHOULD** match the name case-insensitively at the root, and **MUST NOT** look for it in subfolders.
- Writers **MUST** copy every other entry of the archive unchanged (byte for byte) when adding or replacing the walkthrough, and **MUST NOT** leave more than one `walkthrough.json` entry.
- A writer **MAY** rename page entries when the user asks to change the page order. It **MUST** then update every page reference in the walkthrough to match, and **MUST** still keep the contents of every entry unchanged.
- A writer **MAY** add page entries when the user asks to insert a page, and **MAY** leave out a page it added itself when the user undoes that. It **MUST NOT** change the contents of any other entry.
- As the only exception to these rules, a writer that changes the pages at the user's request **MAY** update a `ComicInfo.xml` at the root so that its page entries and page count fit the new pages. It **MUST NOT** change anything else in that file.

### 2.2 Sidecar file (optional)

A walkthrough **MAY** instead be stored next to the archive, for collections that cannot be modified or for sharing a walkthrough without the comic.

- Name: the archive's file name with its extension replaced by `.walkthrough.json`.
  `MyComic.cbz` → `MyComic.walkthrough.json`
- Location: the same directory as the archive.

### 2.3 Precedence

1. If the archive contains `walkthrough.json`, the reader uses it and ignores any sidecar.
2. Otherwise, if a sidecar exists and the reader can access it, the reader uses the sidecar.
3. Otherwise, the book has no walkthrough and the reader shows it in plain page mode.

### 2.4 Encoding

- The file **MUST** be JSON ([RFC 8259](https://www.rfc-editor.org/rfc/rfc8259)) encoded as UTF-8, without a byte-order mark.
- Comments and trailing commas are not allowed.
- Writers **SHOULD** pretty-print the file with 2-space indentation, to keep diffs readable.

---

## 3. Top-Level Object

```jsonc
{
  "format": "comic-walkthrough",        // required
  "version": "0.1",                     // required
  "readingDirection": "ltr",            // optional, default "ltr"
  "defaults": { … },                    // optional
  "pages": [ … ],                       // required
  "views": [ … ]                        // required
}
```

| Field              | Type   | Required | Description                                                                                                                                                                         |
| ------------------ | ------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`           | string | yes      | Always `"comic-walkthrough"`. Readers **MUST** reject a file with any other value, except the [legacy name](#31-legacy-format-name).                                                |
| `version`          | string | yes      | Format version, `"<major>.<minor>"`. See [§10 Versioning](#10-versioning).                                                                                                          |
| `readingDirection` | string | no       | `"ltr"` (left to right, the default) or `"rtl"` (right to left, e.g. manga). Affects how spreads are laid out ([§5.2](#52-coordinate-system)) and which way navigation gestures go. |
| `defaults`         | object | no       | Book-wide settings. See [§8 Settings and Overrides](#8-settings-and-overrides).                                                                                                     |
| `pages`            | array  | yes      | Fingerprints of the page images the walkthrough refers to. See [§4](#4-pages).                                                                                                      |
| `views`            | array  | yes      | The views in reading order. See [§5](#5-views).                                                                                                                                     |

### 3.1 Legacy format name

Some files have `"format": "cellwalker-walkthrough"`. Apart from that name they are the same format, so readers **SHOULD** accept it and treat the file like any other. Editors **MUST** write `"comic-walkthrough"`, also when re-saving a file that has the legacy name. The JSON Schema describes files as they are to be written, so it rejects the legacy name.

---

## 4. Pages

Each entry identifies one image in the archive and records what it looked like when the walkthrough was written.

```jsonc
{ "file": "002.jpg", "width": 1988, "height": 3056, "sha256": "9f2c…e1" }
```

| Field    | Type    | Required | Description                                                                                                                                                      |
| -------- | ------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `file`   | string  | yes      | Path of the image entry inside the archive, relative to the root, using `/` as the separator (e.g. `"chapter1/002.jpg"`). Case-sensitive. Unique within `pages`. |
| `width`  | integer | yes      | Image width in pixels, > 0.                                                                                                                                      |
| `height` | integer | yes      | Image height in pixels, > 0.                                                                                                                                     |
| `sha256` | string  | no       | Lowercase hex SHA-256 of the entry's **uncompressed** bytes. Writers **SHOULD** include it.                                                                      |

- Every page referenced by a view **MUST** appear in `pages`.
- The order of `pages` has no meaning; the reading order is given by `views`.
- Pages of the archive that are not referenced by any view are **not shown** in guided mode (for example ads or blank pages the author chose to skip). Editors **SHOULD** warn about unreferenced pages.

---

## 5. Views

A view is what the camera moves over: one page, or two pages placed side by side.

```jsonc
{
  "id": "v2",                           // optional
  "pages": ["002.jpg", "003.jpg"],      // required: 1 or 2 files, in reading order
  "showFullPage": "after",              // optional override
  "background": "#ffffff",              // optional override
  "transitionMs": 600,                  // optional override
  "cells": [ … ]                        // required (may be empty)
}
```

| Field                                        | Type            | Required | Description                                                                                                          |
| -------------------------------------------- | --------------- | -------- | -------------------------------------------------------------------------------------------------------------------- |
| `id`                                         | string          | no       | Stable identifier, unique within the file. Useful for editors and diffs; readers do not need it.                     |
| `pages`                                      | array of string | yes      | One or two `file` values from `pages`, **in reading order** (the page read first comes first, for both LTR and RTL). |
| `cells`                                      | array           | yes      | The cells of this view in reading order. May be empty (see [§7](#7-playback-sequence)).                              |
| `showFullPage`, `background`, `transitionMs` |                 | no       | Overrides; see [§8](#8-settings-and-overrides).                                                                      |

- A view with more than two pages is invalid in v0.1.
- The same page **MAY** appear in more than one view (for example once alone and once as part of a spread), though this is uncommon.

### 5.1 Why views are ordered and cells are nested

The `views` array is the reading sequence of the book. Nesting cells inside their view means:

- a page with no cells (a cover, a splash page) still has a place in the sequence, and
- a cell always belongs to exactly one view, so there is no ambiguity about which image it is drawn on.

### 5.2 Coordinate system

All shape coordinates are in **view space**:

1. Each page in the view is scaled so that its height is **1**. A page of `width × height` pixels therefore has a scaled width of `width / height`.
2. The scaled pages are placed side by side with no gap, **left to right as they appear on screen**:
   - `ltr`: the first page in `pages` is on the left.
   - `rtl`: the first page in `pages` is on the right.
3. The origin `(0, 0)` is the top-left corner of the leftmost page. **x grows to the right and y grows downward.**
4. The view is `W` units wide and `1` unit high, where `W` is the sum of the scaled page widths.

A single-page view is the same system with one page: `W = width / height`.

```
              Two-page spread, readingDirection "rtl"
              pages: ["010.jpg", "011.jpg"]   (each 1200 × 1800 px)

   (0,0)                     (0.667,0)                  (1.333,0)
     ┌─────────────────────────┬─────────────────────────┐
     │                         │                         │
     │        011.jpg          │        010.jpg          │
     │    (read 2nd, left)     │    (read 1st, right)    │
     │                         │                         │
     │             ┌───────────┼──────────┐              │
     │             │ cell that crosses    │              │
     │             │ the gutter           │              │
     │             └───────────┼──────────┘              │
     │                         │                         │
     └─────────────────────────┴─────────────────────────┘
   (0,1)                     (0.667,1)                  (1.333,1)

   scaled width of each page = 1200 / 1800 = 0.667      W = 1.333
```

Converting a pixel `(px, py)` on a page to view space, where `offsetX` is the sum of the scaled widths of the pages to its left on screen:

```
x = offsetX + px / height
y = py / height
```

Because coordinates are relative to page height, a walkthrough still lines up if the images are resized, as long as their aspect ratio is unchanged.

Pages of different sizes in one spread are allowed; each is scaled to height 1 independently.

Coordinates **SHOULD** lie within `[0, W] × [0, 1]`. Readers **MUST** accept values outside that range and treat the area outside the images as background.

---

## 6. Shapes

Every cell has exactly one shape. v0.1 defines three shape types: `rect` and `polygon` outline part of the view, and `full` shows the whole view.

### 6.1 `rect`

An axis-aligned rectangle.

```jsonc
{ "type": "rect", "x": 0.05, "y": 0.04, "w": 0.55, "h": 0.30 }
```

| Field    | Type   | Description                    |
| -------- | ------ | ------------------------------ |
| `x`, `y` | number | Top-left corner in view space. |
| `w`, `h` | number | Width and height, both > 0.    |

### 6.2 `polygon`

A simple polygon.

```jsonc
{ "type": "polygon", "points": [[0.10, 0.52], [0.62, 0.50], [0.60, 0.95], [0.08, 0.97]] }
```

| Field    | Type              | Description                    |
| -------- | ----------------- | ------------------------------ |
| `points` | array of `[x, y]` | Vertices in order. At least 3. |

- The polygon is closed implicitly: the last point connects back to the first. Writers **MUST NOT** repeat the first point at the end.
- Points **MAY** be listed clockwise or counter-clockwise.
- The polygon **MUST** be simple: its edges do not cross each other, and it has no holes.
- Readers **SHOULD** skip a cell whose polygon is invalid (fewer than 3 points, non-numeric values) and continue with the next cell. Readers **MAY** render self-intersecting polygons with the non-zero fill rule instead of skipping them.

### 6.3 `full`

The whole view: the same camera and clip as a full-view step ([§7](#7-playback-sequence)).

```jsonc
{ "type": "full" }
```

It has no other fields. Use it to show the whole page (or spread) **between** cells of the same view, for example to reveal a large artwork after a few close-ups, then zoom back in for the next cell. Like any cell, it can override `background` and `transitionMs`.

### 6.4 `bounds` and future shape types

Any shape **MAY** include a `bounds` field: the shape's axis-aligned bounding box, in the same form as a rect (`{ "x", "y", "w", "h" }`).

- Shape types added in later versions (for example curves or shapes with holes) **MUST** include `bounds`.
- A reader that meets a shape type it does not know **MUST** use `bounds` as a rectangular cell instead. If `bounds` is missing, it skips the cell.
- For `rect` and `polygon`, `bounds` is optional and readers **SHOULD** compute it themselves.

---

## 7. Playback Sequence

A reader turns the walkthrough into a flat list of **steps**. For each view, in order:

1. If the view's effective `showFullPage` is `"before"` or `"both"`, add a **full-view step**, unless the view's first cell is already a `full` cell.
2. Add one step for each cell, in order. A cell with a `full` shape is a full-view step; any other cell is a **cell step**.
3. If the effective `showFullPage` is `"after"` or `"both"`, add a full-view step, unless the view's last cell is already a `full` cell.

A view with **no cells** always produces exactly one full-view step, whatever its `showFullPage` value.

`showFullPage` is a shortcut for the common case of showing the whole view at the start or end. A full view in the **middle** of a view's cells is written as a `full` cell ([§6.3](#63-full)). The "unless" rules above stop the reader from showing the whole view twice in a row when both are used.

| Step           | Camera                                      | Clip shape                        |
| -------------- | ------------------------------------------- | --------------------------------- |
| Full-view step | Fits the whole view (`W × 1`) to the screen | Rectangle covering the whole view |
| Cell step      | Fits the cell's bounding box to the screen  | The cell's shape                  |

How much padding the camera leaves around a cell, and the easing curve, are left to the reader.

### 7.1 Cells

```jsonc
{
  "id": "c7",                      // optional
  "shape": { … },                  // required
  "background": "#ffffff",         // optional override
  "transitionMs": 1200             // optional override
}
```

| Field                        | Type   | Required | Description                                     |
| ---------------------------- | ------ | -------- | ----------------------------------------------- |
| `id`                         | string | no       | Stable identifier, unique within the file.      |
| `shape`                      | object | yes      | A shape from [§6](#6-shapes).                   |
| `background`, `transitionMs` |        | no       | Overrides; see [§8](#8-settings-and-overrides). |

The reference editor fills in a missing cell `id` when it opens a book (and gives a new `id` to any later cell that repeats one), so files it saves carry cell ids. `id` stays optional in the format.

### 7.2 Transitions

Moving from step A to step B:

- The camera moves from A's camera to B's camera.
- The clip shape morphs from A's shape to B's shape. How shapes are morphed is left to the reader. (The reference implementation matches points on the two outlines and interpolates between them.)
- The background color changes from A's to B's.
- If A and B are on different views, the reader also changes the image underneath (the reference implementation cross-fades).
- All of these run together over B's effective `transitionMs`. Going backward uses the effective `transitionMs` of the step being entered.

---

## 8. Settings and Overrides

| Setting        | Type                                            | Spec default | Book (`defaults`) | View | Cell |
| -------------- | ----------------------------------------------- | ------------ | ----------------- | ---- | ---- |
| `background`   | string `"#RRGGBB"`                              | `"#000000"`  | ✓                 | ✓    | ✓    |
| `transitionMs` | integer ≥ 0                                     | `400`        | ✓                 | ✓    | ✓    |
| `showFullPage` | `"none"` \| `"before"` \| `"after"` \| `"both"` | `"none"`     | ✓                 | ✓    | —    |

The **effective** value of a setting is the first one found in this order: **cell → view → `defaults` → spec default**.

- `background` is a 6-digit hex color, case-insensitive (`"#1a1a1a"`).
- `transitionMs` of `0` means an instant cut.
- A full-view step added by `showFullPage` uses the view's effective `background` and `transitionMs`. A `full` cell uses its own, like any cell.
- `showFullPage` is not a cell setting. To show the whole view between cells, add a `full` cell ([§6.3](#63-full)).
- An invalid or unknown setting value is ignored, as if it were not present, so the next level applies.
- Readers **MAY** let the user override these settings (for example, a reader-wide "faster transitions" option).

---

## 9. Reader Behavior

### 9.1 Matching pages

Readers match each entry in `pages` to an archive entry by **file name** (`file`).

| File found? | `width`/`height`/`sha256` match?          | Result                                                              |
| ----------- | ----------------------------------------- | ------------------------------------------------------------------- |
| yes         | yes (or `sha256` absent and size matches) | Play normally.                                                      |
| yes         | no                                        | Play, and show a notice that the walkthrough **may be misaligned**. |
| no          | —                                         | Skip every view that uses this page.                                |

- Readers **SHOULD** check width and height. Checking `sha256` is **optional**, because hashing every page can be slow on phones; a reader that skips it treats the hash as matching.
- If **more than half** of the views are skipped, the reader **SHOULD** offer to switch to plain page mode.
- A notice about a mismatch **SHOULD** be shown once per book, not on every page.

### 9.2 Errors

| Problem                                                                             | Reader behavior                                                                 |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| File is not valid JSON, `format` is wrong, or a required top-level field is missing | Ignore the walkthrough; plain page mode with a notice.                          |
| `version` has a newer **major** version than the reader supports                    | Ignore the walkthrough; plain page mode with a notice suggesting an app update. |
| A view is invalid (e.g. no `pages`, more than 2 pages, unknown page)                | Skip the view.                                                                  |
| A cell is invalid (e.g. missing or invalid shape)                                   | Skip the cell.                                                                  |

### 9.3 Plain page mode

Readers **SHOULD** always let the user switch between guided mode and plain page mode, and **MUST** use plain page mode when there is no usable walkthrough.

---

## 10. Versioning

`version` is a string `"<major>.<minor>"`, for example `"0.1"`.

- A **minor** version only **adds** things: new optional fields, new values, new shape types (with `bounds`). A file valid in `X.n` is valid in `X.(n+1)`.
- A **major** version may change or remove things.
- Readers **MUST** accept any file with the same major version, whatever its minor version, and **MUST** ignore fields and values they do not understand.
- Readers **MUST NOT** use a file with a newer major version (see [§9.2](#92-errors)).
- Editors that re-save a file **MUST** keep fields they do not understand, and **SHOULD** write the lowest version that covers the features the file uses.
- These rules apply from `0.1` onward; `0.x` is not treated as "anything goes".

### 10.1 Extensions

Applications **MAY** store their own data in fields whose names start with **`x-`** (for example `"x-myapp-notes"`), at any level. These fields will never be standardized, and other readers ignore them.

---

## 11. Examples

### 11.1 Single pages, left to right

A cover with no cells, then one large artwork page: two close-ups, a full-page reveal, one more close-up, and the full page again at the end.

```json
{
  "format": "comic-walkthrough",
  "version": "0.1",
  "readingDirection": "ltr",
  "defaults": {
    "background": "#000000",
    "transitionMs": 400,
    "showFullPage": "none"
  },
  "pages": [
    { "file": "001.jpg", "width": 1988, "height": 3056, "sha256": "3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b8550" },
    { "file": "002.jpg", "width": 1988, "height": 3056, "sha256": "a1f3c8d2e4b5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f" }
  ],
  "views": [
    {
      "id": "cover",
      "pages": ["001.jpg"],
      "cells": []
    },
    {
      "id": "p2",
      "pages": ["002.jpg"],
      "showFullPage": "after",
      "cells": [
        { "id": "p2-1", "shape": { "type": "rect", "x": 0.03, "y": 0.03, "w": 0.59, "h": 0.30 } },
        { "id": "p2-2", "shape": { "type": "polygon", "points": [[0.03, 0.35], [0.62, 0.35], [0.62, 0.62], [0.03, 0.70]] } },
        { "id": "p2-reveal", "shape": { "type": "full" }, "transitionMs": 900 },
        { "id": "p2-3", "shape": { "type": "polygon", "points": [[0.03, 0.72], [0.62, 0.64], [0.62, 0.97], [0.03, 0.97]] } }
      ]
    }
  ]
}
```

Each page is `1988 / 3056 ≈ 0.651` wide in view space. Steps: cover (full view) → p2-1 → p2-2 → **p2-reveal** (whole page, slower 0.9 s transition) → p2-3 → page 2 (full view, from `showFullPage: "after"`).

### 11.2 Right to left, with a spread and a gutter-crossing cell

A manga page, then a two-page spread. The spread's first cell crosses the gutter, and its last cell is a slow, white-background reveal.

```json
{
  "format": "comic-walkthrough",
  "version": "0.1",
  "readingDirection": "rtl",
  "defaults": {
    "background": "#111111",
    "transitionMs": 350,
    "showFullPage": "before"
  },
  "pages": [
    { "file": "009.png", "width": 1200, "height": 1800 },
    { "file": "010.png", "width": 1200, "height": 1800 },
    { "file": "011.png", "width": 1200, "height": 1800 }
  ],
  "views": [
    {
      "id": "p9",
      "pages": ["009.png"],
      "showFullPage": "none",
      "cells": [
        { "shape": { "type": "rect", "x": 0.33, "y": 0.02, "w": 0.32, "h": 0.40 } },
        { "shape": { "type": "rect", "x": 0.02, "y": 0.02, "w": 0.30, "h": 0.40 } },
        { "shape": { "type": "polygon", "points": [[0.02, 0.44], [0.65, 0.44], [0.65, 0.98], [0.02, 0.90]] } }
      ]
    },
    {
      "id": "spread-10-11",
      "pages": ["010.png", "011.png"],
      "showFullPage": "both",
      "cells": [
        {
          "id": "gutter",
          "shape": { "type": "polygon", "points": [[0.30, 0.03], [1.31, 0.03], [1.31, 0.45], [0.30, 0.52]] }
        },
        { "shape": { "type": "rect", "x": 0.69, "y": 0.50, "w": 0.62, "h": 0.47 } },
        {
          "id": "reveal",
          "shape": { "type": "rect", "x": 0.02, "y": 0.55, "w": 0.64, "h": 0.42 },
          "background": "#ffffff",
          "transitionMs": 1200
        }
      ]
    }
  ]
}
```

Notes on the spread:

- `pages` is in reading order: `010.png` is read first, so in `rtl` it sits on the **right** (x from 0.667 to 1.333) and `011.png` on the left (x from 0 to 0.667). `W = 1.333`.
- The `gutter` cell spans x 0.30 → 1.31, across both pages.
- Steps for the spread: full spread → gutter → lower half of `010.png` → reveal (white background, 1.2 s transition) → full spread.

---

## 12. Reference Material

- JSON Schema for this format: [`walkthrough-0.1.schema.json`](../packages/format/schema/walkthrough-0.1.schema.json). It checks structure only; the reader rules in [§9](#9-reader-behavior) (cross-references, version handling, skipping invalid items) cannot be expressed in it.
- Reference implementation (types, parser, serializer): [`packages/format`](../packages/format).
- Plan and background: [PLAN.md](PLAN.md).
