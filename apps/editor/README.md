# @panelwalker/editor

The panelwalker editor: open a CBZ, draw and order cells, set playback options, preview, and save the walkthrough back into the CBZ. See [docs/PLAN.md](../../docs/PLAN.md) for the full feature list and [docs/walkthrough-format.md](../../docs/walkthrough-format.md) for the file format.

**How to use it is in the [user guide](https://skylerburger.github.io/panelwalker/guide/editor.html)**, whose source is [site/guide/editor.html](../../site/guide/editor.html). When a change affects what people see or do, update the guide in the same pull request: its text, and any [pictures and clips](../../scripts/guide-media/README.md) that show it. This file covers how the editor works inside.

## Page edits

Leaving a page out only changes the walkthrough. Moving, inserting and deleting pages changes the CBZ on the next save.

- **Saving renames the page files** so that they sort in the new order, in every comic reader. The existing names are reused: a page moved to third place takes the third page's name and keeps its own extension. If that can't give a correct order, all pages get plain numbers. The images themselves don't change.
- **After that save, the editor continues with the saved copy**, so thumbnails load again and the zoom resets. You can still undo the move.
- **A blank page is saved as a small PNG.** Its name sorts between its neighbors (`012a.png` after `012.jpg`), so the other pages usually keep their names. If there is no such name, pages are renamed as after a reorder. Its size is that of the nearest single or wide page. If the book has no wide page, wide is two single pages side by side. If it has only wide pages, single is half of one.
- **Page entries in `ComicInfo.xml` are updated**: they are put in the new order and still point at the same pages, so bookmarks, for example, stay right. An inserted page is added to the page count, and gets an entry if all other pages have one. Only the file at the root of the CBZ is updated. It is saved unchanged, and can then be wrong, if it is damaged, if its page count or positions don't fit the book, or if the CBZ has images that Cellwalker doesn't show, such as BMP.
- **The only page left in the walkthrough can't be left out.** Pages missing from the CBZ don't count, as readers skip them. A page that is in several views is taken out of all of them.

## Saving

**Save** writes `walkthrough.json` into the CBZ. The page images are copied as they are, so the comic stays a normal CBZ. Pages are added or renamed only after [page edits](#page-edits).

In desktop Chromium browsers such as Chrome and Edge (over HTTPS or on localhost), saving uses the system's save window:

- **The first Save asks where to put the file.** You can change the name or folder, or pick an existing file to overwrite. Later saves go straight to that file, until you open another book or reload the page.
- **Save as…** in the button bar's menu asks again. The editor then continues with the new file and shows its name.
- **Cancelling saves nothing.** The book counts as saved only once the file is fully written.
- **If writing fails**, your edits and draft are kept and the editor says so. The browser empties an existing file as soon as you pick it, so that file may be empty until a save succeeds. Keep the tab open and save again.
- **The book is read from a private copy** made when you open it, so overwriting the original is safe. The browser drops the copy after you open another book or close the tab. If there isn't room for it, a notice says so and Save downloads instead.
- **Closing the tab while a file is being written** asks first, since that file could be left empty.
- **If the browser refuses to open the window**, Save downloads the file.

In other browsers, and in Chrome on Android, Save downloads the file under its original name.

- **Duplicates are repaired on open.** A view id, a cell id or a page entry that repeats an earlier one is fixed when the book opens (later duplicates get a new id; repeated page entries are dropped), and a notice says so. The strict format writers refuse duplicates, but because the editor repairs them first, its saves don't fail on them.
- **Missing pages are kept.** If the walkthrough lists a page that is not in the CBZ, a notice says so on open. Save keeps that entry as it is (without a fresh hash) instead of failing.

## Import and export JSON

Import goes through the same path as opening a book, so it gets the same repairs and notices (duplicates, missing pages, ignored parts). An unsaved blank page that the file doesn't list is dropped, and an undone one that it shows comes back.

- **JSON exported before a reorder doesn't fit the saved comic afterwards**, because the same names now belong to other pages. Export includes a hash of each page, so importing such a file shows a warning. Files without hashes can't be checked.
- **Exported JSON holds the order of the views, not of the page files.** Importing it into the original comic doesn't rename any pages.

## Settings

The player resolves each setting from the most specific level that has a value: cell, then view, then book, then the built-in default. The editor sets book and view values; cell values already in a file are kept. A value that equals the built-in default is still stored, so it stays fixed if the default changes later.

## Theme

The theme is saved in the browser with the other preferences, and applies in other open tabs too. A small script in `index.html` sets the saved theme before the first paint, so the page does not flash in another one. `src/state/theme.ts` does the same when the choice changes, and a test checks that the two match. In `index.css`, use `var(--surface)` and `var(--text)`, not `Canvas` and `CanvasText`, which have no sepia version.

## Panels

The views panel and the side panel can be resized by their inner edge and hidden, with the tab on that edge or by dragging it.

- **A panel collapses at half its minimum width**, during the drag. Between that and the minimum it stays at its minimum. `draggedWidth` in `src/state/panel-width.ts` has the rule, and it works the same for dragging a collapsed panel out.
- **The drag and the tab change the same preference.** The drag saves it on release. Until then the panel only looks collapsed, so going back or pressing Esc keeps the focus and scroll position inside it.
- **Components in a panel use `usePanelShown`**, not the preference, to know when they can scroll.
- **Collapsing never saves a width**, so the tab brings the panel back as wide as it was.
- **The handle sits beside its panel, not in it** (`src/ui/ResizablePanel.tsx`). A hidden panel would take the handle with it and end the drag. For a collapsed panel the handle lies over the window's edge, takes no space and shows only under the pointer. It has no keys there.

## Converting a box

A box becomes a polygon with the button on its row in the **Cells** tab, or with `Alt`+click on one of its corners, on the canvas and in Preview's **Edit shape**.

- **Only the shape changes.** The four points are exactly the box's corners, and the cell keeps its id, settings and place in the order.
- **It is one undo step**, also when `Alt`+drag converts the box and moves the corner in one go.
- **Only corners convert.** With `Alt` on the middle of an edge, the handle still resizes the box. On a small box, the handle nearest the pointer decides.
- **`altPress` in `src/canvas/select-gesture.ts`** decides what a press with `Alt` does, for the canvas and Preview alike.

## Magnifier

While a polygon vertex is placed or moved, or a box is drawn or resized, a round magnifier beside the pointer shows where the point will land, on the canvas and in Preview's **Edit shape**. With the Box and Polygon tools it shows before the first press too. Preferences can turn it off or change its zoom.

- **It shows the landing point, not the pointer.** The two differ while Shift is held, at the edge of the view, when a move is stopped so the outline doesn't cross itself, and when a box is at its smallest size.
- **For a box it shows the dragged corner.** When an edge is dragged, it shows the point of that edge level with the pointer, so moving along the edge checks it against the artwork. Moving a whole box has no single point to show, so there is no magnifier.
- **It magnifies what the canvas shows now**, 2 to 20 times, or 10 unless changed. The picture then moves as much with the pointer at every zoom. It stops at the maximum zoom of the canvas, or of Preview, and hides once that is reached. The size, distance and zoom range are constants in `src/canvas/lens.ts`.
- **It is a second SVG with its own camera**, drawing the same page component as the canvas. Preview's page is drawn by the player, so there the magnifier loads the page images itself, when editing a shape starts. It shows the artwork without the mask.

## Editing in Preview

**Edit shape** follows the canvas's rules for shapes: the same clamping, minimum size and no-flip rules for boxes, and the same limits on polygon vertices.

- **Each drag, addition or removal is one edit**, so it is one undo step. A drag is applied when the pointer is released.
- **Undo and redo** only cover the edits made since **Edit shape** was chosen, so pressing undo too often never changes another cell.
- **The mask setting** is saved in the browser with the other preferences, never in the walkthrough, so readers don't see it.
- **Esc** cancels a drag in progress; otherwise it drops the vertex selection; otherwise it leaves edit mode; otherwise it closes Preview.

## Fullscreen

Esc normally leaves fullscreen, but the editor also uses it to cancel drags, clear the selection and close dialogs. In Chrome and Edge the editor asks to keep Esc for itself; if that is allowed, holding Esc leaves fullscreen. If not, and in other browsers, Esc leaves fullscreen.

## Autosave

While you edit, the editor saves your work in progress as a draft about a second after your last change. When the tab is hidden or closing, a pending draft is written right away. This is best effort: a browser may still end the page before the write completes. While you have unsaved edits, the browser also asks before you leave the page.

- **What is stored:** the walkthrough, the page order if you changed it, the color and size of blank pages you inserted, the CBZ's file name and the time of the draft. The comic's pages are not copied.
- **Where:** in your browser's IndexedDB (database `panelwalker-editor`), keyed by a fingerprint of the CBZ's page list. Saving a new `walkthrough.json` into the file doesn't change the fingerprint, so the draft still matches the saved file. Saving a new page order or a blank page does change it, and the editor moves on to the new one.
- **On open:** if a draft exists for the book, a banner shows when it was saved, with **Restore** and **Discard**.
- **When it is cleared:** after a successful Save, or when you choose Discard. Save leaves a draft you haven't decided on alone. Importing a walkthrough while the banner is showing replaces that draft with the import.
- **Per browser:** drafts live in one browser profile on one machine. They don't follow you to another browser or device, and clearing site data removes them. If IndexedDB isn't available, autosave is off and nothing else changes.

## Installing and working offline

The editor is an installable web app (vite-plugin-pwa, `generateSW`), like the viewer. Installing needs HTTPS or localhost.

- **Offline:** after the first visit the editor starts, opens, edits and saves without a connection. The service worker stores the app only, never your comics. It is off in dev, so build and use `pnpm --filter @panelwalker/editor preview` to try it. That uses port 4175, not the viewer's 4173: browsers know an installed app by its address, so on one port the two would pass for the same app.
- **Open with:** once installed, the system can open `.cbz` files with the editor (desktop Chromium only). It reuses the open window, and asks first if that has unsaved edits. The viewer offers to open them too, so pick a default in the system's settings.
- **Hosting:** all paths are relative to Vite's `base`, so a sub-path only needs that set. Host the editor and viewer side by side, such as `/editor/` and `/viewer/`. If one is inside the other's folder, the outer app's scope covers both.

### Updates

A new version downloads in the background, and a banner offers it. **Update** reloads the editor into it, which closes the open book. The button is off while there are unsaved edits, a half-drawn polygon or a file being written. **Later** hides the banner. The new version is then used once every editor window has been closed.

The editor never reloads by itself. All its windows share one service worker, so updating in one window switches the worker for all of them, but the other windows keep running and show the banner until you update them too. The code is in `src/update/`.

### App icons

The PNG icons in `public/` are made from `public/icon.svg`. After changing it, run:

```
pnpm --filter @panelwalker/editor pwa-assets
```

## Buttons and icons

- Use `IconButton` (`src/ui/IconButton.tsx`) for a button that shows only an icon, and `TooltipButton` for one that also shows text. Their tooltip shows on hover and on keyboard focus, so don't add a `title`.
- Pass `unavailable` instead of `disabled`, so the button keeps focus and can still show its tooltip.
- Import icons by name from `lucide-react`. The chosen icons are listed in [the UI spike](../../docs/editor-ui-spike.md#icon-shopping-list).
- The build writes the licenses of all bundled packages to `dist/third-party-licenses.md`. Deploy it with the app.
