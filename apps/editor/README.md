# @cellwalker/editor

The cellwalker editor: open a CBZ, draw and order cells, set playback options, preview, and save the walkthrough back into the CBZ. See [docs/PLAN.md](../../docs/PLAN.md) for the full feature list and [docs/walkthrough-format.md](../../docs/walkthrough-format.md) for the file format.

## Going to a page

Type a page number in the header's page field and press Enter to go to the view with that page. Press G to get to the field from the keyboard, and Esc to leave it. Pages are counted in the book's current order, so the numbers match the thumbnail strip. If a page is not in the walkthrough, the editor says so and stays where it is.

To find a page by its picture, press T or the grid button beside the page field. Click a thumbnail to go to it. With the keyboard, move with the arrow keys, Home, End, PageUp and PageDown, then press Enter to go there or Esc to stay where you were. Dimmed pages are not in the walkthrough, so they can't be picked.

## Editing pages

The controls for whole pages are behind **Edit pages**, at the top of the pages panel. Moving, inserting and deleting pages changes the comic itself when you save. [Leaving a page out](#leaving-a-page-out-of-the-walkthrough) or adding it back only changes the walkthrough, as does the rest of the editor. It is off each time you open a book. Turning it off hides the controls and keeps the changes you made.

### Leaving a page out of the walkthrough

With **Edit pages** on, the button with a minus sign on a thumbnail leaves that page out, for example an ad. Guided mode then skips it, in Preview and in the viewer. The image stays in the comic, and page mode still shows it.

- **It always asks first**, and says how many cells will be removed with the page. It is one undo step, and Undo brings back the view with its cells and settings.
- **The page is then dimmed** in the thumbnail strip. **Add as view** puts it back, without the cells it had.
- **A page in a spread can't be left out.** Split the spread first.
- **The only page left in the walkthrough can't be left out.** Add another page first. Pages missing from the CBZ don't count, as readers skip them.
- **A page that is in several views** is taken out of all of them.

### Reordering pages

With **Edit pages** on, drag the grip on an item in the thumbnail strip to move it. With the keyboard, focus the grip and press Space or Enter to pick the item up, the arrow keys to move it, Space or Enter to drop it, or Esc to cancel. One drop is one undo step.

- **A view moves as a whole**, with its cells. To move one page of a spread, split the spread first.
- **Pages that are not in the walkthrough** can be moved too.
- **Saving renames the page files** so that they sort in the new order, in every comic reader. The existing names are reused: a page moved to third place takes the third page's name and keeps its own extension. If that can't give a correct order, all pages get plain numbers. The images themselves don't change.
- **After that save, the editor continues with the saved copy**, so thumbnails load again and the zoom resets. You can still undo the move.
- **Page entries in `ComicInfo.xml` are updated**: they are put in the new order and still point at the same pages, so bookmarks, for example, stay right. Only the file at the root of the CBZ is updated. It is saved unchanged, and can then be wrong, if it is damaged, if its page count or positions don't fit the book, or if the CBZ has images that Cellwalker doesn't show, such as BMP.
- **JSON exported before a reorder doesn't fit the saved comic afterwards**, because the same names now belong to other pages. Export includes a hash of each page, so importing such a file shows a warning. Files without hashes can't be checked.
- **Exported JSON holds the order of the views, not of the page files.** Importing it into the original comic doesn't rename any pages.

### Inserting a blank page

With **Edit pages** on, **Insert blank page…** adds a white or black page before or after the selected view, for example to fix spreads that are off by one.

- **It becomes its own view**, and no other view changes. Use **Pair with next page** or **Auto-pair…** to put it in a spread. To insert between the two pages of a spread, split the spread first.
- **Size:** choose between the size of the nearest single page and that of the nearest wide page. If the book has no wide page, wide is two single pages side by side. If it has only wide pages, single is half of one.
- **Saving adds the page to the CBZ as a small PNG.** Its name sorts between its neighbors (`012a.png` after `012.jpg`), so the other pages usually keep their names. If there is no such name, pages are renamed as after a reorder. Existing images don't change.
- **Undo or the trash button removes it.** Undo also works after a save: the next save then leaves the page out. Once you open the saved comic again, it is a page like any other. The trash button on its item in the thumbnail strip deletes it, as it does any page that is not in a spread.
- **`ComicInfo.xml` is updated** as after a reorder, and so is its page count. The new page gets an entry if all other pages have one.

## Saving

**Save** writes `walkthrough.json` into the CBZ. The page images are copied as they are, so the comic stays a normal CBZ. Pages are added or renamed only if you [edited the pages](#editing-pages).

In desktop Chromium browsers such as Chrome and Edge (over HTTPS or on localhost), saving uses the system's save window:

- **The first Save asks where to put the file.** You can change the name or folder, or pick an existing file to overwrite. Later saves go straight to that file, until you open another book or reload the page.
- **Save as…** in the header's menu asks again. The editor then continues with the new file and shows its name.
- **Cancelling saves nothing.** The book counts as saved only once the file is fully written.
- **If writing fails**, your edits and draft are kept and the editor says so. The browser empties an existing file as soon as you pick it, so that file may be empty until a save succeeds. Keep the tab open and save again.
- **The book is read from a private copy** made when you open it, so overwriting the original is safe. The browser drops the copy after you open another book or close the tab. If there isn't room for it, a notice says so and Save downloads instead.
- **Closing the tab while a file is being written** asks first, since that file could be left empty.
- **If the browser refuses to open the window**, Save downloads the file.

In other browsers, and in Chrome on Android, Save downloads the file under its original name.

- **Duplicates are repaired on open.** A view id, a cell id or a page entry that repeats an earlier one is fixed when the book opens (later duplicates get a new id; repeated page entries are dropped), and a notice says so. The strict format writers refuse duplicates, but because the editor repairs them first, its saves don't fail on them.
- **Missing pages are kept.** If the walkthrough lists a page that is not in the CBZ, a notice says so on open. Save keeps that entry as it is (without a fresh hash) instead of failing.

## Import and export JSON

In the header's menu, **Export JSON** saves the walkthrough on its own. It asks where to put it every time, or downloads it where Save would download. **Import JSON** loads a `walkthrough.json` into the open book. Import goes through the same path as opening a book, so it gets the same repairs and notices (duplicates, missing pages, ignored parts). If the book has unsaved edits, the editor asks before replacing them. An unsaved [blank page](#inserting-a-blank-page) that the file doesn't list is dropped, and an undone one that it shows comes back.

## Settings

Settings control how the player draws and animates a view:

- **Background**: the color around the cell.
- **Transition (ms)**: how long the move to the next cell takes.
- **Show full page**: never, before the cells, after the cells, or before and after.

Set them for the whole book in the side panel's **Book** tab, or override them for one view in its **View** tab. A view setting set to **Inherit from book** follows the book value. A value that equals the built-in default is still stored, so it stays fixed if the default changes later.

The player resolves each setting from the most specific level that has a value: cell, then view, then book, then the built-in default. The editor sets book and view values; cell values already in a file are kept.

## Theme

**Preferences**, in the header's menu, has a **Theme** choice: System (follows the device, the default), Light, Sepia or Dark. It applies at once, also in other open tabs, and is saved in the browser with the other preferences. It colors the editor only, never the comic or the background around cells.

A small script in `index.html` sets the saved theme before the first paint, so the page does not flash in another one. `src/state/theme.ts` does the same when the choice changes, and a test checks that the two match. In `index.css`, use `var(--surface)` and `var(--text)`, not `Canvas` and `CanvasText`, which have no sepia version.

## Panning at the canvas edge

A shape often reaches past what is on screen. While you draw or drag one, push the pointer against the edge of the canvas and the page pans that way. It speeds up the further past the edge you go and the longer you stay there, and in a corner it pans both ways. It keeps going while the pointer is still, and stops when you move back over the canvas or the page can't pan further.

- **It works** while you draw a box or a polygon, and while you drag a whole cell, a resize handle or a vertex. It never pans when you only move the pointer.
- **Drawing a polygon** holds no button, so panning starts after a short wait. To use a panel partway through, press anything in it: panning stops until the pointer is back over the canvas. It also stops when the pointer leaves the window.
- **Holding Shift** still keeps to one direction. Only moving the pointer picks it, not the panning.
- **It is not an edit**, so there is nothing to undo.

## Polygon vertices

With the select tool, select a polygon on the canvas to see its vertices. Drag one to move it.

- **Add:** hold Alt (Option on a Mac) and move the pointer along the outline. A point slides along it. Click to add a vertex there, or press and drag to add and move it in one go. Close to a vertex no point shows, since a press there grabs the vertex: zoom in to add one nearby.
- **Remove:** click a vertex to select it, then press Delete or Backspace. The vertex before it is selected next, so you can keep pressing. Esc drops the vertex selection. With no vertex selected, Delete removes the whole cell.
- **Refused:** a polygon keeps at least 3 vertices, and a removal can't make the polygon flat or its outline cross itself. The vertex then stays, and a brief message says why. A polygon that already crosses itself skips those last two rules, so you can repair it.

Each addition or removal is one undo step.

## Preview

**Preview** opens a full-window overlay with the same player the viewer uses, starting at the selected cell. Press Esc or use the Close button to return to editing. Closing selects the view and cell last shown, including after edits (page mode and errors leave the selection alone).

### Editing in Preview

In guided mode, on a polygon or box cell, the **Edit shape** toggle lets you adjust the cell while you see it as the reader will. It is off every time Preview opens.

- **Polygons:** drag a vertex. Hold Shift to move it only horizontally or vertically from where it is, as on the canvas. **Boxes:** drag any of the 8 handles to resize. The clamping, minimum size and no-flip rules are the same as on the canvas, and a polygon vertex still can't cross the outline. Full-page cells have no handles.
- **Add and remove vertices** as on the canvas, with the same rules: see [Polygon vertices](#polygon-vertices). Hold Alt (Option) near the outline to add one, or click one and press Delete or Backspace to remove it. With no vertex selected, Delete does nothing here, so it can't remove the cell. Clicking away from the handles drops the selection.
- **Each drag, addition or removal is one edit**, so it is one undo step. A drag is applied when you release the pointer. The zoom and position stay where they were.
- **Undo and redo** work with the same keys as on the canvas, or with the buttons beside the mask slider. They only cover the edits made since you chose **Edit shape**, so pressing undo too often never changes another cell. **Done** ends that: to undo further, close Preview and undo in the editor.
- **Zoom and pan freely**, with the canvas's controls: scroll to pan (Shift+scroll goes sideways), Ctrl+scroll or pinch to zoom at the pointer, and hold Space and drag, or drag with the middle button, to pan. On a touch screen, drag with one finger to pan and pinch to zoom. You can zoom out until the whole view fits, and pan past the cell. **Done** returns to the cell's normal framing.
- **Dragging a handle to the edge pans too**, [as on the canvas](#panning-at-the-canvas-edge). Preview fills the window, so when the window is maximized there may be no room to go past the edge. Hold the pointer there and the panning speeds up by itself.
- **The cell is locked:** clicks, taps, swipes and the arrow keys don't move to another cell until you choose **Done**, so missing a handle does no harm.
- **Mask slider:** fades the background painted around the cell, from 100% (solid) to 0% (see-through), so you can line the outline up with the artwork. The neighboring page of a spread shows through too. The arrow keys move it 1% at a time. The mask is always solid when you are not editing. The setting is saved in the browser with the other preferences, never in the walkthrough, so readers don't see it.
- Handles are hidden while the camera moves and return when it settles.
- While editing, the toggle reads **Done** and **Close** is hidden, so you can't close Preview by accident. Esc cancels a drag in progress; otherwise it drops the vertex selection; otherwise it leaves edit mode; otherwise it closes Preview.

## Fullscreen

The button beside **Preview**, or `F`, enters and leaves fullscreen. Preview has its own button, and `F` works there too.

Esc normally leaves fullscreen, but the editor also uses it to cancel drags, clear the selection and close dialogs. In Chrome and Edge the editor asks to keep Esc for itself; if you allow it, hold Esc to leave fullscreen. If you don't, and in other browsers, Esc leaves fullscreen.

## Autosave

While you edit, the editor saves your work in progress as a draft about a second after your last change. When the tab is hidden or closing, a pending draft is written right away. This is best effort: a browser may still end the page before the write completes. While you have unsaved edits, the browser also asks before you leave the page.

- **What is stored:** the walkthrough, the page order if you changed it, the color and size of blank pages you inserted, the CBZ's file name and the time of the draft. The comic's pages are not copied.
- **Where:** in your browser's IndexedDB (database `cellwalker-editor`), keyed by a fingerprint of the CBZ's page list. Saving a new `walkthrough.json` into the file doesn't change the fingerprint, so the draft still matches the saved file. Saving a new page order or a blank page does change it, and the editor moves on to the new one.
- **On open:** if a draft exists for the book, a banner shows when it was saved, with **Restore** and **Discard**.
- **When it is cleared:** after a successful Save, or when you choose Discard. Save leaves a draft you haven't decided on alone. Importing a walkthrough while the banner is showing replaces that draft with the import.
- **Per browser:** drafts live in one browser profile on one machine. They don't follow you to another browser or device, and clearing site data removes them. If IndexedDB isn't available, autosave is off and nothing else changes.

## Installing and working offline

The editor is an installable web app (vite-plugin-pwa, `generateSW`), like the viewer. In Chrome or Edge, install it from the address bar or the browser's menu to get its own window and icon. Installing needs HTTPS or localhost.

- **Offline:** after the first visit the editor starts, opens, edits and saves without a connection. The service worker stores the app only, never your comics. It is off in dev, so build and use `pnpm --filter @cellwalker/editor preview` to try it. That uses port 4175, not the viewer's 4173: browsers know an installed app by its address, so on one port the two would pass for the same app.
- **Open with:** once installed, the system can open `.cbz` files with the editor (desktop Chromium only). It reuses the open window, and asks first if that has unsaved edits. The viewer offers to open them too, so pick a default in the system's settings.
- **Hosting:** all paths are relative to Vite's `base`, so a sub-path only needs that set. Host the editor and viewer side by side, such as `/editor/` and `/viewer/`. If one is inside the other's folder, the outer app's scope covers both.

### Updates

A new version downloads in the background, and a banner offers it. **Update** reloads the editor into it, which closes the open book. The button is off while there are unsaved edits, a half-drawn polygon or a file being written. **Later** hides the banner. The new version is then used once every editor window has been closed.

The editor never reloads by itself. All its windows share one service worker, so updating in one window switches the worker for all of them, but the other windows keep running and show the banner until you update them too. The code is in `src/update/`.

### App icons

The PNG icons in `public/` are made from `public/icon.svg`. After changing it, run:

```
pnpm --filter @cellwalker/editor pwa-assets
```

## Buttons and icons

- Use `IconButton` (`src/ui/IconButton.tsx`) for a button that shows only an icon, and `TooltipButton` for one that also shows text. Their tooltip shows on hover and on keyboard focus, so don't add a `title`.
- Pass `unavailable` instead of `disabled`, so the button keeps focus and can still show its tooltip.
- Import icons by name from `lucide-react`. The chosen icons are listed in [the UI spike](../../docs/editor-ui-spike.md#icon-shopping-list).
- The build writes the licenses of all bundled packages to `dist/third-party-licenses.md`. Deploy it with the app.
