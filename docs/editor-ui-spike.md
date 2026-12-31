# Editor UI Spike (CW-75)

The editor is getting busy, with many buttons and toolbars. The goal of this spike
([issue #75](https://github.com/SkylerBurger/panelwalker/issues/75)) is to explore
a simpler layout and agree on a direction before building it.

**Decision: layout B, the tool rail.** Tools move to a slim strip beside the canvas,
rare actions move into a menu, and one tabbed panel holds the cells, view settings
and book settings.

[#178](https://github.com/SkylerBurger/panelwalker/issues/178) later replaced the
header and the tool rail with one [button bar](#button-bar). The menu and the tabbed
panel stay. "Chosen layout" below describes what the editor has now.

Constraints:

- This spike makes a decision only. It changes no editor code.
- Desktop comes first, with keyboard and mouse as the main input. Tablet support
  gets its own ticket. The layout should not make that harder later.
- Icons come from [Lucide](https://lucide.dev) (ISC license).
- The viewer shares the icon style only. It keeps its own toolbar, whose buttons are
  in one card at the top center with the book's title below them (PW-178).

## Layouts compared

Three clickable mockups were tried. Page height is a page or spread at Fit in the
same 1440 x 900 window, with every panel at its starting state.

| Layout            | Idea                                                          | Page height | Verdict                                                                   |
| ----------------- | ------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------- |
| A. Tidy header    | Today's layout, with rare actions in a File menu              | 552 px      | Nothing to relearn, but the most buttons on screen                        |
| **B. Tool rail**  | Tools in a side strip, settings in one tabbed panel           | **641 px**  | Chosen. The largest page, and both panels can be hidden                   |
| C. Contextual bar | A bar that changes with the selection, pages along the bottom | 424 px      | The fewest buttons, but the smallest page, and actions are harder to find |

B takes one idea from C: buttons for the polygon being drawn.

## Chosen layout

| Area                                       | What it holds                                                                                                                             |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Button bar, main row                       | Menu, Undo, Redo, Select, Box, Polygon, Preview, Save, More buttons                                                                       |
| Button bar, tray                           | Previous view, view number field and count, Next view, Find a view, Zoom out, zoom level, Zoom in, Fit, Fullscreen                        |
| Button bar, while a polygon is being drawn | Undo last point, Close shape and Cancel, in the tray's place                                                                              |
| Menu                                       | Open CBZ, Save as…, Import JSON, Export JSON, Preferences, Keyboard shortcuts                                                             |
| Views panel (left)                         | Thumbnails and Add as view, as today                                                                                                      |
| Panel tabs                                 | A slim tab on each panel's inner edge, which hides and shows the panel                                                                    |
| Side panel, Cells tab                      | The cell list, as today                                                                                                                   |
| Side panel, View tab                       | The view's page numbers and file names, Pair with next page or Split spread, and the view's background, transition and full page settings |
| Side panel, Book tab                       | File name, page and view counts, reading direction, the default background, transition and full page settings, and Auto-pair              |

- **Previous and next view** do the same as PageUp and PageDown, and show
  "View 2 of 4" between them, where the number can be typed over. They are in the
  tray, which `G` opens to reach the number.
- **The polygon buttons** take the tray's place. They can cover the top of the page,
  as the tray can, but the page does not move when they come and go.
- **The file name** is in the Book tab in full, and in the browser tab's title. The
  button bar has no room to spare for it.
- **A small toast** says whether a walkthrough was found when a book opens, then goes
  away after 5 seconds. Messages that need attention stay as banners.
- **The view controls bar goes away.** Its controls move to the View and Book tabs.
- Canvas gestures, banners, dialogs and Preview keep working as they do today. The
  empty state keeps its Open CBZ button.

### Rules for the build

- Every icon-only button has an accessible name, and a tooltip with its shortcut.
  The tooltip shows on hover and on keyboard focus.
- Every action that has a keyboard route today keeps it. Menus work with the arrow
  keys and Esc, and closing one returns focus to its button.
- Drawing and editing cells by keyboard is not a goal.
- Actions marked to keep a text label in the icon list keep it. The ones on the button
  bar and in Preview are the exceptions: Polygon, Fit, Preview, Save, Edit shape and
  Done rely on their tooltips. The polygon buttons keep their text.
- `lucide-react` is imported one icon at a time in the editor. The viewer copies in
  the few SVGs it needs, because it is close to its 60 KB bundle budget. Both ship
  the Lucide license notice.

### Build order

Each issue leaves the editor working, so they can ship one at a time.

1. [#80](https://github.com/SkylerBurger/panelwalker/issues/80): Lucide icons and tooltips
2. [#81](https://github.com/SkylerBurger/panelwalker/issues/81): Move rare actions into a menu
3. [#82](https://github.com/SkylerBurger/panelwalker/issues/82): One side panel with Cells, View and Book tabs
4. [#83](https://github.com/SkylerBurger/panelwalker/issues/83): Tool rail beside the canvas
5. [#84](https://github.com/SkylerBurger/panelwalker/issues/84): Hide the side panels, with previous and next view buttons
6. [#85](https://github.com/SkylerBurger/panelwalker/issues/85): Buttons for the polygon being drawn
7. [#86](https://github.com/SkylerBurger/panelwalker/issues/86): Tablet support, after the redesign
8. [#87](https://github.com/SkylerBurger/panelwalker/issues/87): Viewer toolbar icons

### Button bar

Settled in [#178](https://github.com/SkylerBurger/panelwalker/issues/178).

- One card hangs from the top center of the window, over the canvas. It is centered on
  the window and not on the canvas, so no button moves when a panel is hidden or
  resized.
- The buttons used less often are in a tray below the main row, which More buttons
  opens. It starts closed each time the editor loads.
- `G` opens the tray to type a view number, and it closes again when the field is left.
  A tray opened with More buttons stays open.
- Fit places the page below the closed bar, and leaves room for the panel tabs at the
  sides.
- A blue dot on Save shows unsaved changes, and a spinner shows a save under way.
  Neither changes the button's width. The tooltip says that Save downloads the CBZ
  only in browsers without the save window.
- Where the bar would cover a side panel, it is a strip above the panels instead. The
  page stays where it is on screen when the tray or the polygon buttons make the strip
  taller, so that it does not move under the pointer.

### Hidden panels

Settled in [#84](https://github.com/SkylerBurger/panelwalker/issues/84).

- The previous and next arrows point up and down, like the list in the views panel
  and the PageUp and PageDown keys. They mean the same in every book, so nothing
  flips for right-to-left books.
- Hidden panels stay hidden the next time the editor opens. The choice is kept in
  the browser with the other preferences.

### Resizable panels and thumbnail captions

Settled in [#101](https://github.com/SkylerBurger/panelwalker/issues/101).

- Each panel's inner edge is a handle: drag it, or focus it and use the arrow keys,
  Home and End. A double click goes back to the default width, and Esc cancels a drag.
- Dragging the edge to less than half the panel's minimum width collapses the panel,
  and dragging from the window's edge brings it out again (PW-179). A collapsed panel
  leaves only its tab on screen (PW-178), and the window's edge lights up under the
  pointer. The edge has no keys, as the tab does the same.
- The views panel can be 11 to 28rem wide and the side panel 14 to 28rem, but never
  more than 30% of the window. Widths are kept with the other preferences.
- Thumbnails grow and shrink with the views panel.
- Captions show view numbers, and page numbers only for pages in no view (PW-177).
  The View tab lists the page numbers and file names, so they don't depend on a
  tooltip that touch users can't open.

### Thumbnail grid

Settled in [#112](https://github.com/SkylerBurger/panelwalker/issues/112).

- A Find a view button (`layout-grid`) beside the view number field, or `T`, opens a
  near-fullscreen dialog. In the tray it stays reachable with the views panel hidden.
- Its "Page number" field goes to the view with that page (PW-177).
- One tile per view, 240px high, so a spread is one wide tile. Pages in no view are
  dimmed and can't be picked.
- Moving through the grid does not select a view. Enter, Space or a click does.
- The button is away with the rest of the tray while a polygon is being drawn.

### Polygon buttons

Settled in [#85](https://github.com/SkylerBurger/panelwalker/issues/85).

- Undo last point (`undo-2`), Close shape (`check`) and Cancel (`x`) show an icon and
  text, after a "Drawing polygon" title. The text tells Undo last point apart from
  Undo, which has the same icon.
- They take the tray's place in the button bar, and an open tray comes back when the
  draft ends (PW-178). The row fits a 744 px tablet with its full text.
- Clicking a button returns focus to the canvas, so Backspace and Enter keep working.
  Pressing one with the keyboard leaves focus on it until the draft ends.
- While drawing, Undo and Redo are off only for a step that would drop the unfinished
  polygon for good, by going to another view or changing the view's pages (PW-181).

The rest of this document lists the UI as it was before the redesign. It was made by
reading the code, not by testing on a device.

## Current controls

**Estimated use is a guess, for Skyler to correct.** It is not based on any data.
The scale is constant, often, sometimes, rare.

In "Accessible name", "text" means the name comes from visible text, "label" means
it comes from a `<label>`, and "aria-label" means it is set in the code. "none"
means there is nothing. In "Tooltip", "none" means there is no `title`. Tooltips
show on mouse hover only.

### Empty state (no book open)

| Control  | What it does               | Shown when   | Shortcut | Accessible name | Tooltip | Estimated use |
| -------- | -------------------------- | ------------ | -------- | --------------- | ------- | ------------- |
| Open CBZ | Opens the file picker      | No book open | none     | text: Open CBZ  | none    | often         |
| Drop CBZ | Opens a file dropped on it | Any time     | none     | none            | none    | sometimes     |

### Header

The header only shows with a book open.

| Control           | What it does                                                                                       | Shown when                                 | Shortcut                 | Accessible name                | Tooltip                           | Estimated use |
| ----------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------ | ------------------------------ | --------------------------------- | ------------- |
| File name         | Shows the book's file name. Not a control. Long names are cut off                                  | Always                                     | none                     | text: file name                | file name                         | constant      |
| Book facts        | Shows page count, view count and whether a walkthrough was found. Not a control                    | Always                                     | none                     | text                           | none                              | rare          |
| Save              | Writes the walkthrough into the CBZ and downloads it. Reads "Saving…" and is disabled while saving | Always                                     | none                     | text: Save                     | none                              | often         |
| Undo              | Undoes the last edit                                                                               | Always. Disabled with nothing to undo      | Ctrl/⌘+Z                 | text: Undo                     | "Undo (Ctrl/⌘+Z)"                 | often         |
| Redo              | Redoes an edit                                                                                     | Always. Disabled with nothing to redo      | Ctrl/⌘+Shift+Z or Ctrl+Y | text: Redo                     | "Redo (Ctrl/⌘+Shift+Z or Ctrl+Y)" | sometimes     |
| Preview           | Plays the walkthrough full window                                                                  | Always. Disabled with no views             | Enter                    | text: Preview                  | none                              | often         |
| Book settings     | Opens and closes a panel of defaults for every view                                                | Always                                     | none                     | text: Book settings            | none                              | rare          |
| Background        | Sets the default background colour                                                                 | Book settings open. Disabled while loading | none                     | label: Background              | none                              | rare          |
| Transition (ms)   | Sets the default transition time. Shows an error for bad input                                     | Book settings open. Disabled while loading | none                     | label: Transition (ms)         | none                              | rare          |
| Show full page    | Sets when the full page shows: Never, Before the cells, After the cells, Before and after          | Book settings open. Disabled while loading | none                     | label: Show full page          | none                              | rare          |
| Open CBZ          | Opens another book                                                                                 | Always                                     | none                     | text: Open CBZ                 | none                              | sometimes     |
| Import JSON       | Loads a walkthrough from a JSON file                                                               | Always                                     | none                     | text: Import JSON              | none                              | rare          |
| Export JSON       | Downloads the walkthrough as JSON                                                                  | Always                                     | none                     | text: Export JSON              | none                              | rare          |
| Preferences       | Opens the Preferences dialog                                                                       | Always                                     | none                     | text: Preferences              | none                              | rare          |
| ? (shortcut help) | Opens the keyboard shortcuts dialog                                                                | Always                                     | ?                        | aria-label: Keyboard shortcuts | "Keyboard shortcuts (?)"          | rare          |

### Page strip

| Control        | What it does                                               | Shown when                                                    | Shortcut                                       | Accessible name                                    | Tooltip                                                       | Estimated use |
| -------------- | ---------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------- | ------------- |
| View thumbnail | Selects the view. Shows number, layout chip and cell count | One per view                                                  | PageUp, PageDown. Up, Down, Home, End in strip | aria-label: "View N, page X, layout, N cells"      | none on the button. Layout chip and page names have their own | constant      |
| Add as view    | Adds an unused page to the walkthrough                     | One per page not in the walkthrough. Disabled if size unknown | none                                           | text: Add as view (the same for every unused page) | none                                                          | sometimes     |

The strip scrolls. It has no drag to reorder, and no control to remove a view.

### View controls (above the canvas)

These show when the book has at least one view.

| Control                            | What it does                                      | Shown when                                              | Shortcut | Accessible name                      | Tooltip                       | Estimated use |
| ---------------------------------- | ------------------------------------------------- | ------------------------------------------------------- | -------- | ------------------------------------ | ----------------------------- | ------------- |
| View number and layout chip        | Shows the selected view and layout. Not a control | Always                                                  | none     | text: "View N Single/Wide/Pair"      | long layout name, on the chip | constant      |
| Split spread                       | Splits a pair into two views                      | The selected view can be split (replaces Pair)          | none     | text: Split spread                   | none                          | sometimes     |
| Pair with next page                | Joins this view and the next into a spread        | Otherwise. Disabled with a reason text if it can't pair | none     | text: Pair with next page            | none                          | sometimes     |
| Left to right                      | Sets reading direction for the whole book         | Always. Pressed when active                             | none     | text: Left to right                  | none                          | rare          |
| Right to left                      | Sets reading direction for the whole book         | Always. Pressed when active                             | none     | text: Right to left                  | none                          | rare          |
| Auto-pair…                         | Opens the Auto-pair dialog                        | Always                                                  | none     | text: Auto-pair…                     | none                          | rare          |
| Background (view)                  | Overrides the background for this view            | Always. Disabled while inheriting                       | none     | label: Background                    | none                          | rare          |
| Inherit from book (background)     | Turns the override off or on                      | Always                                                  | none     | label: Inherit from book, in a group | none                          | rare          |
| Transition (ms) (view)             | Overrides the transition time for this view       | Always. Disabled while inheriting                       | none     | label: Transition (ms)               | none                          | rare          |
| Inherit from book (transition)     | Turns the override off or on                      | Always                                                  | none     | label: Inherit from book, in a group | none                          | rare          |
| Show full page (view)              | Overrides the full page setting for this view     | Always. Disabled while inheriting                       | none     | label: Show full page                | none                          | rare          |
| Inherit from book (show full page) | Turns the override off or on                      | Always                                                  | none     | label: Inherit from book, in a group | none                          | rare          |

### Canvas tools and zoom

These float over the canvas. They are not shown when there are no views. The
canvas then only says to add a page from the strip.

| Control      | What it does                                      | Shown when | Shortcut        | Accessible name                                  | Tooltip       | Estimated use |
| ------------ | ------------------------------------------------- | ---------- | --------------- | ------------------------------------------------ | ------------- | ------------- |
| Select       | Picks the select tool                             | Always     | V               | text: Select                                     | "Select (V)"  | constant      |
| Box          | Picks the box tool                                | Always     | B               | text: Box                                        | "Box (B)"     | constant      |
| Polygon      | Picks the polygon tool                            | Always     | P               | text: Polygon                                    | "Polygon (P)" | often         |
| Zoom out (−) | Zooms out one step                                | Always     | - or _ (canvas) | aria-label: Zoom out                             | none          | sometimes     |
| Zoom level   | Shows zoom as a percent of fit. Not a control     | Always     | none            | aria-label on a plain span, which may be ignored | none          | rare          |
| Zoom in (+)  | Zooms in one step                                 | Always     | + or = (canvas) | aria-label: Zoom in                              | none          | sometimes     |
| Fit          | Fits the view to the canvas                       | Always     | 0 (canvas)      | text: Fit                                        | none          | often         |
| Canvas       | The drawing area. Takes focus for the canvas keys | Always     | see keys below  | aria-label: long help text                       | none          | constant      |

### Cell list

| Control           | What it does                                  | Shown when   | Shortcut                                            | Accessible name                        | Tooltip                | Estimated use |
| ----------------- | --------------------------------------------- | ------------ | --------------------------------------------------- | -------------------------------------- | ---------------------- | ------------- |
| Cell count        | Shows the number of cells. Not a control      | Always       | none                                                | text: "Cells N"                        | none                   | rare          |
| Reorder grip (⋮⋮) | Drag to change reading order                  | One per cell | Space or Enter, arrows, Space or Enter. Esc cancels | aria-label: Reorder cell N             | none                   | often         |
| Cell row          | Selects the cell. Shows number and shape type | One per cell | none                                                | text: number and Box/Polygon/Full view | none                   | often         |
| Duplicate         | Copies the cell, selects the copy and Select  | One per cell | Ctrl/⌘+D (selected cell)                            | aria-label: Duplicate cell N           | "Duplicate (Ctrl/⌘+D)" | sometimes     |
| Delete (×)        | Deletes the cell                              | One per cell | Delete or Backspace (not from inside the list)      | aria-label: Delete cell N              | none                   | often         |

With no cells, the list shows "No cells yet" and names the Box and Polygon tools.

### Dialogs

The settings panel is listed under Header. All dialogs below are modal. Esc closes
or cancels them.

| Control                    | What it does                                          | Shown when                                                     | Shortcut       | Accessible name                           | Tooltip | Estimated use |
| -------------------------- | ----------------------------------------------------- | -------------------------------------------------------------- | -------------- | ----------------------------------------- | ------- | ------------- |
| Confirm: Cancel            | Drops the edit. Has focus first                       | Pair, split or direction change would remove cells or settings | Esc            | text: Cancel                              | none    | rare          |
| Confirm: Pair/Split/Change | Applies the edit. The label says what is lost         | Same                                                           | none           | text                                      | none    | rare          |
| Auto-pair: −               | One fewer single page before the first pair           | Auto-pair dialog. Disabled at 0                                | none           | aria-label: One fewer single page         | none    | rare          |
| Auto-pair: number          | Sets how many single pages come first                 | Auto-pair dialog                                               | Enter applies  | label: Single pages before the first pair | none    | rare          |
| Auto-pair: +               | One more single page                                  | Auto-pair dialog. Disabled at the maximum                      | none           | aria-label: One more single page          | none    | rare          |
| Auto-pair: Cancel          | Closes the dialog                                     | Auto-pair dialog                                               | Esc            | text: Cancel                              | none    | rare          |
| Auto-pair: Auto-pair       | Applies the layout shown. The label says what is lost | Auto-pair dialog. Disabled if invalid or nothing would change  | Enter in field | text                                      | none    | rare          |
| Show cell badges           | Shows or hides cell numbers on the canvas             | Preferences                                                    | none           | label: Show cell badges                   | none    | rare          |
| Badge size                 | Small, Medium or Large                                | Preferences                                                    | arrows         | labels, in a "Size" group                 | none    | rare          |
| High contrast              | Uses black and white badges                           | Preferences                                                    | none           | label: High contrast                      | none    | rare          |
| Badge color                | Sets the badge colour                                 | Preferences. Disabled with high contrast                       | none           | label: Badge color                        | none    | rare          |
| Reset badge color          | Goes back to the default                              | Preferences. Disabled with no custom colour or high contrast   | none           | aria-label: Reset badge color             | none    | rare          |
| Selected badge color       | Sets the selected badge colour                        | Preferences. Disabled with high contrast                       | none           | label: Selected badge color               | none    | rare          |
| Reset selected badge color | Goes back to the default                              | Preferences. Disabled with no custom colour or high contrast   | none           | aria-label: Reset selected badge color    | none    | rare          |
| Preferences: Close         | Closes the dialog. Changes already apply              | Preferences                                                    | Esc            | text: Close                               | none    | rare          |
| Shortcut help: Close       | Closes the dialog                                     | Keyboard shortcuts dialog. Has focus first                     | Esc            | text: Close                               | none    | rare          |

The browser also asks before you leave the page with unsaved edits.

### Banners and overlays

| Control          | What it does            | Shown when        | Shortcut | Accessible name | Tooltip | Estimated use |
| ---------------- | ----------------------- | ----------------- | -------- | --------------- | ------- | ------------- |
| Dismiss (error)  | Closes the error banner | There is an error | none     | text: Dismiss   | none    | rare          |
| Restore          | Restores unsaved work   | A draft was found | none     | text: Restore   | none    | rare          |
| Discard          | Throws the draft away   | A draft was found | none     | text: Discard   | none    | rare          |
| Dismiss (notice) | Closes a notice         | One per notice    | none     | text: Dismiss   | none    | rare          |

Two overlays have no controls. "Opening book…" shows while loading, and makes the
workspace (not the header) inert. "Drop a CBZ to open it" shows while a file is
dragged over the window.

### Preview

A full-window dialog. Its buttons are icons in one dark row at the top center (#187).
Playing: Edit shape, Fullscreen, Close. Editing a shape: Mask, Undo, Redo, Fullscreen,
Done.

| Control          | What it does                                         | Shown when                                              | Shortcut                 | Accessible name                    | Tooltip | Estimated use |
| ---------------- | ---------------------------------------------------- | ------------------------------------------------------- | ------------------------ | ---------------------------------- | ------- | ------------- |
| Mask             | Fades the mask, to show the artwork around the cell  | While editing                                           | Left and Right arrows    | Mask opacity                       | none    | sometimes     |
| Undo, Redo       | Steps through the edits made since Edit shape        | While editing                                           | Ctrl/⌘+Z, Ctrl/⌘+Shift+Z | Undo, Redo                         | yes     | sometimes     |
| Edit shape       | Shows the shape handles                              | Not editing. Greyed out unless on a box or polygon cell | none                     | Edit shape                         | yes     | sometimes     |
| Fullscreen       | Enters or leaves fullscreen                          | Where the browser has it                                | F                        | Enter fullscreen, Leave fullscreen | yes     | sometimes     |
| Done             | Hides the shape handles                              | While editing, in Close's place                         | Esc                      | Done                               | yes     | sometimes     |
| Close            | Closes Preview and selects the last cell shown       | Not editing. Has focus on open                          | Esc                      | Close                              | yes     | often         |
| Next or previous | Tap the right or left third (mirrored right to left) | Always                                                  | Left and Right arrows    | none                               | none    | often         |
| Swipe            | Next or previous step                                | Touch or pen, not zoomed                                | Left and Right arrows    | none                               | none    | often         |
| Zoom             | Pinch or mouse wheel                                 | Always                                                  | none                     | none                               | none    | sometimes     |
| Pan              | Drag                                                 | Zoomed in                                               | none                     | none                               | none    | rare          |
| Double-tap       | Unzoom, or switch between guided and page mode       | On the current cell (guided), a cell (page), or zoomed  | none                     | none                               | none    | rare          |
| Shape handles    | Drag to resize the box or move a polygon point       | While editing, when the camera is at rest               | none                     | none                               | none    | sometimes     |
| Picture          | The playing page. Not a control                      | Always                                                  | none                     | none                               | none    | constant      |

Preview itself is named by aria-label: Preview. Esc steps out one level: drag,
then vertex selection, then edit mode, then Preview.

### Canvas gestures

| Control            | What it does                                          | Shown when                    | Shortcut             | Accessible name | Tooltip       | Estimated use |
| ------------------ | ----------------------------------------------------- | ----------------------------- | -------------------- | --------------- | ------------- | ------------- |
| Draw box           | Drag to add a box cell (at least 6 px a side)         | Box tool                      | none                 | none            | none          | constant      |
| Add polygon point  | Click or tap                                          | Polygon tool                  | none                 | none            | none          | often         |
| Close polygon      | Click or tap the first point                          | Polygon draft                 | Enter                | none            | none          | often         |
| Undo last point    | Removes the last polygon point                        | Polygon draft, canvas focused | Backspace            | none            | none          | sometimes     |
| Cancel drawing     | Drops a polygon draft, or a box, move or resize drag  | During a draft or drag        | Esc                  | none            | none          | sometimes     |
| Axis lock          | Holds the corner or point to horizontal or vertical   | Drawing a box or polygon      | Hold Shift           | none            | none          | sometimes     |
| Select cell        | Click or tap a cell                                   | Select tool                   | none                 | none            | none          | constant      |
| Cycle overlapping  | Click the selected cell again to select the one below | Select tool, cells overlap    | none                 | none            | none          | sometimes     |
| Deselect           | Click or tap empty canvas                             | Select tool                   | Esc                  | none            | none          | often         |
| Move cell          | Drag a box or polygon cell                            | Select tool                   | none                 | none            | none          | often         |
| Resize box         | Drag one of 8 handles                                 | Select tool, box selected     | none                 | none            | resize cursor | often         |
| Move polygon point | Drag a point handle                                   | Select tool, polygon selected | none                 | none            | move cursor   | sometimes     |
| Pan: space drag    | Hold Space and drag                                   | Any tool                      | Space + drag         | none            | grab cursor   | often         |
| Pan: middle drag   | Drag with the middle button                           | Any tool                      | none                 | none            | grab cursor   | sometimes     |
| Pan: wheel         | Scroll. Shift turns it sideways                       | Always                        | wheel, Shift + wheel | none            | none          | often         |
| Zoom: wheel        | Ctrl or ⌘ and scroll, about the pointer               | Always                        | Ctrl/⌘ + wheel       | none            | none          | often         |

Full view cells can be selected (by clicking the outline) but not moved or
resized. Cell number badges are not clickable.

## Keyboard shortcuts without a visible control

These are the entries in the `SHORTCUTS` table with no button of their own. All
the other entries have one.

| Key      | What it does                  | Other route                  |
| -------- | ----------------------------- | ---------------------------- |
| PageUp   | Previous page                 | Tap a thumbnail in the strip |
| PageDown | Next page                     | Tap a thumbnail in the strip |
| Enter    | Close the polygon being drawn | Click or tap the first point |

These keys are not in `SHORTCUTS`. They are handled locally.

| Key                             | What it does                        | Where                 |
| ------------------------------- | ----------------------------------- | --------------------- |
| Arrows                          | Pan                                 | Canvas focused        |
| + or =, - or _, 0               | Zoom in, zoom out, fit              | Canvas focused        |
| Backspace                       | Remove the last polygon point       | Canvas focused        |
| Space + drag                    | Pan                                 | Canvas                |
| Shift                           | Axis lock                           | While drawing         |
| Esc                             | Cancel a draft or drag, or deselect | Outside the cell list |
| Arrow Up, Arrow Down, Home, End | Change view                         | Page strip focused    |
| Left, Right                     | Step                                | Preview               |

Most `SHORTCUTS` keys do not fire from inside the cell list. Only undo, redo and
duplicate do.

## Gaps today

File paths are under `apps/editor/src/`.

### No keyboard route

- Drawing a box or polygon needs a pointer (`ui/use-canvas-tools.ts:154`,
  `ui/use-polygon-tool.ts:131`). So a new cell cannot be made by keyboard.
- Moving a cell, resizing a box and moving a polygon point need a pointer
  (`ui/use-select-tool.ts:158`). The arrow keys pan instead
  (`ui/WorkspaceCanvas.tsx:374`).
- Preview's shape handles need a pointer (`ui/PreviewEditLayer.tsx:137`).
- Zoom, pan and double-tap mode switching in Preview have no keys. Preview's
  input handler only listens for Left and Right
  (`packages/player/src/input.ts:198`, from the repo root).

### No touch route

- **The canvas cannot be panned by touch.** A pan needs the middle button or
  Space (`ui/WorkspaceCanvas.tsx:316`), the wheel (`:256`) or arrow keys
  (`:374`). The browser cannot pan it either (`index.css:350`). One finger always
  goes to the active tool.
- **The canvas cannot be pinch zoomed.** Only the − , + and Fit buttons work by
  touch (`ui/WorkspaceCanvas.tsx:474`).
- A second finger in the polygon tool adds a point, because non-primary pointers
  are not filtered out (`ui/use-polygon-tool.ts:134`).
- Removing the last polygon point needs Backspace (`ui/WorkspaceCanvas.tsx:353`).
  Picking another tool drops the whole draft.
- Cancelling a drag needs Esc (`ui/use-canvas-tools.ts:130`,
  `ui/use-select-tool.ts:124`).
- Axis lock needs Shift (`ui/use-canvas-tools.ts:141`,
  `ui/use-polygon-tool.ts:63`).
- Tooltips are `title` only, so touch users never see them. This includes the
  shortcut hints, the long layout name (`ui/LayoutChip.tsx:7`) and the full text
  of cut-off file names (`ui/BookHeader.tsx:22`, `ui/ThumbnailStrip.tsx:65`).

There are no right-click or double-click actions in the editor.

### Missing names and tooltips

- Icon or symbol buttons with no tooltip: Zoom out and Zoom in
  (`ui/WorkspaceCanvas.tsx:475`, `:487`), Reorder grip and Delete cell
  (`ui/CellList.tsx:29`, `:66`). All four have an accessible name. So do the
  Auto-pair − and + buttons, which also have no tooltip
  (`ui/AutoPairDialog.tsx:81`, `:103`).
- Every "Add as view" button has the same name. It does not say which page
  (`ui/ThumbnailStrip.tsx:139`).
- "Zoom level" is an `aria-label` on a `<span>` with no role
  (`ui/WorkspaceCanvas.tsx:484`). ARIA does not allow a name there.
- Canvas cells and handles are inside an `aria-hidden` SVG
  (`ui/WorkspaceCanvas.tsx`, `canvas-svg`). The cell list is the only named view
  of the cells.
- The Preview picture and its shape handles have no accessible name
  (`ui/PreviewOverlay.tsx:217`, `ui/PreviewEditLayer.tsx:115`).

### Likely too small for touch

Sizes are worked out from the CSS with a 16 px font. They were not measured. The
usual target is about 44 px, and 24 px is the WCAG 2.2 AA minimum.

| Target                       | Rough size                                  | Source                        |
| ---------------------------- | ------------------------------------------- | ----------------------------- |
| Box resize and point handles | 12 x 12 px                                  | `ui/ToolOverlay.tsx:12`       |
| Preview shape handles        | 20 px circle                                | `ui/PreviewEditLayer.tsx:22`  |
| Full view cell outline       | 8 px stroke                                 | `index.css:406`               |
| Delete cell (×)              | about 22 x 30 px                            | `index.css:764`               |
| Reorder grip                 | about 26 x 30 px                            | `index.css:764`               |
| Duplicate cell               | about 25 x 30 px                            | `index.css:764`               |
| All `.button` buttons        | about 34 px tall                            | `index.css:24`                |
| Canvas toolbar buttons       | at least 36 px wide, about 34 px tall       | `index.css:502`               |
| Checkboxes and radios        | browser default, but their labels also work | `ui/PreferencesDialog.tsx:52` |

### Layout on a tablet

- The header does not wrap (`index.css:95`), and holds 10 buttons or disclosures
  plus the file name and facts.
- The page strip is a fixed 16 rem and the cell list 14 rem (`index.css:517`,
  `:697`). Together they take 480 px of the width.

### Touch behaviour that does work

- Draw, select, move and resize use pointer events, so one finger works.
- The reorder grip works by touch after a 250 ms hold (the drag library's
  default).

## Viewer toolbar

The toolbar is at the top of the viewer. A tap or click on the middle third of the
page shows or hides it.

| Control               | What it does                       | Shown when                    | Shortcut | Accessible name               | Tooltip | Estimated use |
| --------------------- | ---------------------------------- | ----------------------------- | -------- | ----------------------------- | ------- | ------------- |
| Open                  | Opens the file picker              | Toolbar shown                 | none     | text: Open                    | none    | sometimes     |
| Book name             | Shows the file name. Not a control | Toolbar shown                 | none     | text                          | none    | constant      |
| Page view/Guided view | Switches reading mode              | The book has a walkthrough    | none     | text: the mode it switches to | none    | sometimes     |
| Position              | Shows "12 / 80". Not a control     | Toolbar shown                 | none     | text                          | none    | constant      |
| Open comic            | Opens the file picker              | No book open (not in toolbar) | none     | text: Open comic              | none    | often         |

The viewer also takes a dropped file, tap zones, swipes, pinch, drag, double-tap
and the Left and Right keys. It has no key that brings back a hidden toolbar
(`apps/viewer/src/main.ts:241`). Its buttons are about 30 px tall
(`apps/viewer/src/style.css:46`).

## Icon shopping list

Every suggestion exists in Lucide 1.96.0. "No obvious symbol" means users are
unlikely to know the icon without a text label or some learning.

| Action                       | What the icon should say                  | Suggested Lucide icon                                                                                                                                                    | Chosen icon                                                                                  | Keep text label?              |
| ---------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ----------------------------- |
| Open CBZ / Open              | Open a file                               | [folder-open](https://lucide.dev/icons/folder-open)                                                                                                                      |                                                                                              | Viewer and empty state only   |
| Save                         | Save the book                             | [save](https://lucide.dev/icons/save)                                                                                                                                    |                                                                                              | Yes (it downloads a file)     |
| Save as…                     | Save under a name you choose              | [save-pen](https://lucide.dev/icons/save-pen)                                                                                                                            | [save-pen](https://lucide.dev/icons/save-pen)                                                | Yes                           |
| Undo                         | Step back                                 | [undo-2](https://lucide.dev/icons/undo-2)                                                                                                                                |                                                                                              | No                            |
| Redo                         | Step forward                              | [redo-2](https://lucide.dev/icons/redo-2)                                                                                                                                |                                                                                              | No                            |
| Preview                      | Play it                                   | [play](https://lucide.dev/icons/play)                                                                                                                                    |                                                                                              | Yes                           |
| Book settings                | Settings for this book                    | [sliders-horizontal](https://lucide.dev/icons/sliders-horizontal)                                                                                                        |                                                                                              | Yes (easy to mix up)          |
| Preferences                  | Settings for this app                     | [settings](https://lucide.dev/icons/settings)                                                                                                                            |                                                                                              | Yes (easy to mix up)          |
| Import JSON                  | Bring a walkthrough in                    | [file-up](https://lucide.dev/icons/file-up), [file-input](https://lucide.dev/icons/file-input)                                                                           | [file-up](https://lucide.dev/icons/file-up)                                                  | Yes                           |
| Export JSON                  | Send a walkthrough out                    | [file-down](https://lucide.dev/icons/file-down), [file-output](https://lucide.dev/icons/file-output)                                                                     | [file-down](https://lucide.dev/icons/file-down)                                              | Yes                           |
| Keyboard shortcuts           | Help with keys                            | [keyboard](https://lucide.dev/icons/keyboard), [circle-question-mark](https://lucide.dev/icons/circle-question-mark)                                                     |                                                                                              | No                            |
| Add as view                  | Add this page                             | [image-plus](https://lucide.dev/icons/image-plus), [square-plus](https://lucide.dev/icons/square-plus)                                                                   | [square-plus](https://lucide.dev/icons/square-plus)                                          | Yes                           |
| Pair with next page          | Join two pages (no obvious symbol)        | [book-open](https://lucide.dev/icons/book-open), [columns-2](https://lucide.dev/icons/columns-2)                                                                         | [columns-2](https://lucide.dev/icons/columns-2)                                              | Yes                           |
| Split spread                 | Cut in two (no obvious symbol)            | [square-split-horizontal](https://lucide.dev/icons/square-split-horizontal), [unfold-horizontal](https://lucide.dev/icons/unfold-horizontal)                             | [square-split-horizontal](https://lucide.dev/icons/square-split-horizontal)                  | Yes                           |
| Auto-pair                    | Pair all pages for me (no obvious symbol) | [wand-sparkles](https://lucide.dev/icons/wand-sparkles), [book-copy](https://lucide.dev/icons/book-copy)                                                                 | [wand-sparkles](https://lucide.dev/icons/wand-sparkles)                                      | Yes                           |
| Reading direction            | Which way you read (no obvious symbol)    | [arrow-right](https://lucide.dev/icons/arrow-right) and [arrow-left](https://lucide.dev/icons/arrow-left), [arrow-left-right](https://lucide.dev/icons/arrow-left-right) | [layout-arrow-right](https://lucide.dev/icons/layout-arrow-right), flipped for right to left | Yes                           |
| Select tool                  | Pointer                                   | [mouse-pointer-2](https://lucide.dev/icons/mouse-pointer-2)                                                                                                              |                                                                                              | No                            |
| Box tool                     | Draw a rectangle                          | [square-dashed](https://lucide.dev/icons/square-dashed), [square](https://lucide.dev/icons/square)                                                                       | [square-dashed](https://lucide.dev/icons/square-dashed)                                      | No                            |
| Polygon tool                 | Draw a free shape (no obvious symbol)     | [pentagon](https://lucide.dev/icons/pentagon), [waypoints](https://lucide.dev/icons/waypoints)                                                                           | [waypoints](https://lucide.dev/icons/waypoints)                                              | Yes, at least at first        |
| Zoom out                     | Smaller                                   | [zoom-out](https://lucide.dev/icons/zoom-out), [minus](https://lucide.dev/icons/minus)                                                                                   | [zoom-out](https://lucide.dev/icons/zoom-out)                                                | No                            |
| Zoom in                      | Bigger                                    | [zoom-in](https://lucide.dev/icons/zoom-in), [plus](https://lucide.dev/icons/plus)                                                                                       | [zoom-in](https://lucide.dev/icons/zoom-in)                                                  | No                            |
| Fit                          | Show the whole view                       | [maximize](https://lucide.dev/icons/maximize), [scan](https://lucide.dev/icons/scan)                                                                                     | [maximize](https://lucide.dev/icons/maximize)                                                | Yes (reads as full screen)    |
| Reorder cell (reading order) | Drag me (order has no obvious symbol)     | [grip-vertical](https://lucide.dev/icons/grip-vertical), [list-ordered](https://lucide.dev/icons/list-ordered)                                                           | [grip-vertical](https://lucide.dev/icons/grip-vertical)                                      | No                            |
| Duplicate cell               | Copy                                      | [copy](https://lucide.dev/icons/copy)                                                                                                                                    |                                                                                              | No                            |
| Delete cell                  | Remove                                    | [trash-2](https://lucide.dev/icons/trash-2)                                                                                                                              |                                                                                              | No                            |
| Restore draft                | Bring back unsaved work                   | [history](https://lucide.dev/icons/history), [archive-restore](https://lucide.dev/icons/archive-restore)                                                                 |                                                                                              | Yes                           |
| Discard draft                | Throw it away                             | [trash-2](https://lucide.dev/icons/trash-2)                                                                                                                              |                                                                                              | Yes                           |
| Dismiss banner               | Close                                     | [x](https://lucide.dev/icons/x)                                                                                                                                          |                                                                                              | No                            |
| Close (dialogs, Preview)     | Close                                     | [x](https://lucide.dev/icons/x)                                                                                                                                          |                                                                                              | Yes in dialogs, No in Preview |
| Edit shape / Done            | Edit points, then finish                  | [square-pen](https://lucide.dev/icons/square-pen) and [check](https://lucide.dev/icons/check)                                                                            |                                                                                              | Yes                           |
| Auto-pair − and +            | One fewer, one more                       | [minus](https://lucide.dev/icons/minus) and [plus](https://lucide.dev/icons/plus)                                                                                        |                                                                                              | No                            |
| Reset badge color            | Back to default                           | [rotate-ccw](https://lucide.dev/icons/rotate-ccw)                                                                                                                        |                                                                                              | Yes                           |
| Page view (viewer)           | Whole page                                | [file-image](https://lucide.dev/icons/file-image), [maximize](https://lucide.dev/icons/maximize)                                                                         | [layout-template](https://lucide.dev/icons/layout-template)                                  | Yes                           |
| Guided view (viewer)         | Cell by cell (no obvious symbol)          | [scan](https://lucide.dev/icons/scan), [gallery-horizontal](https://lucide.dev/icons/gallery-horizontal)                                                                 | [images](https://lucide.dev/icons/images)                                                    | Yes                           |

Cancel, the confirm buttons and "Inherit from book" should stay as text, so they
are not on the list.

Skyler chose the icons in the "Chosen icon" column. Where it is blank, the first
suggestion stands in until Skyler picks another.

- Lucide has no left-pointing `layout-arrow-right`, so right to left mirrors it
  in CSS.
- The chosen layout also needs [menu](https://lucide.dev/icons/menu),
  [panel-left](https://lucide.dev/icons/panel-left),
  [panel-right](https://lucide.dev/icons/panel-right),
  [chevron-left](https://lucide.dev/icons/chevron-left) and
  [chevron-right](https://lucide.dev/icons/chevron-right).
