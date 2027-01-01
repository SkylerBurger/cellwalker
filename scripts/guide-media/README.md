# The user guide's pictures and clips

`pnpm guide:media` retakes them from the current apps, using the sample comic.

- `pnpm guide:media` retakes everything.
- `pnpm guide:media viewer-page draw-cells` retakes only the ones named.
- `--no-build` uses the site already in `dist/site`. Leave it off after changing an app.

It needs `ffmpeg` and Playwright's headless Chromium. If Chromium is missing, the command says how to install it. CI does not run it.

## When a change affects what people see

1. Find the pictures it affects in the table, and retake them.
2. Look at each one next to the old one. Keep it only if what it shows has changed, and run `git restore` on the rest: a retake can differ by a few pixels even when nothing has changed.
3. For each one kept, check its alt text, caption and stated length. The command prints how long each clip is. If its size changed, update `width` and `height` too.

If the guide needs a new picture, add it to `stills.mjs` or `clips.mjs` and to the table.

## What each one shows

| Name              | Used in                                          | Shows                                                                                                                                                      |
| ----------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `editor-overview` | `editor.html`                                    | The whole editor: the button bar, the views, the page with six cells, and the Cells tab                                                                    |
| `editor-polygon`  | `editor.html`                                    | A selected polygon on the canvas: its outline, points and number badge                                                                                     |
| `editor-spread`   | `editor.html`                                    | Two pages paired, with the View tab and its playback settings                                                                                              |
| `draw-cells`      | `editor.html`                                    | Clip: the button bar, drawing two boxes and a polygon, the buttons shown while drawing, the magnifier, and the Cells tab filling up                        |
| `edit-shape`      | `editor.html`                                    | Clip: Preview and its buttons, Edit shape, the mask slider, dragging a polygon point, and the magnifier                                                    |
| `viewer-guided`   | `viewer.html`                                    | The viewer on a phone in guided view, with its toolbar                                                                                                     |
| `viewer-page`     | `viewer.html`                                    | The viewer on a phone in page view, with its toolbar                                                                                                       |
| `viewer-settings` | `viewer.html`                                    | The viewer's Settings on a phone, with the Tap zones section open                                                                                          |
| `guided-playback` | The landing page, the guide's first page, README | GIF: the viewer moving through the sample, with no toolbar. Its still is for people who prefer reduced motion. Both are in `site/`, not `site/guide/media` |
