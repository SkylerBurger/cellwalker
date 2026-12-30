# Desktop App Spike (CW-118)

Should the editor and the viewer ship as desktop apps?

**Recommendation: not now. Stay with the web apps, make the editor installable
too, and add a fullscreen button to both.** The main wish is the most screen space
for the comic. Fullscreen gives a web app the whole screen, and a desktop app would
need the same button to do it. What a desktop build adds beyond that does not yet
pay for its upkeep.

## What a desktop build would add

| Need                         | Web app                                               | Desktop app (Tauri)                           |
| ---------------------------- | ----------------------------------------------------- | --------------------------------------------- |
| The whole screen             | Yes, with a fullscreen button (to build)              | The same button                               |
| Own window and icon          | Yes, once installed from the browser                  | Yes                                           |
| Save over the opened file    | Desktop Chromium only; other browsers download a copy | Works on Windows with the same code           |
| Open a comic from the system | Installed apps, desktop Chromium only                 | Possible, not tested                          |
| Updates                      | Come with the site                                    | An updater or a new download                  |
| Upkeep                       | None extra                                            | Rust, installers, signing, a build per system |

## What was tried

A Tauri 2.13 app on Windows 11 (WebView2 159), December 2026: one app, with a
window each for the editor and the viewer, loading the existing web builds.

- **Both apps ran.** The only change to their source was one icon path in the
  editor (see below).
- **Saving over the opened file worked** with the editor's existing code. WebView2
  has `showSaveFilePicker`, and showed no extra permission prompt. The saved
  archive was intact, and only `walkthrough.json` had changed.
- **The program is 5.9 MB**, because it uses the WebView2 that is part of Windows.
  No installer was built.

**Not tested:** opening a comic by double-clicking it (the code was written and
compiles, but was never run), large comics, page-turn speed, memory, and anything on
macOS or Linux. Electron was not tried.

## The issue's questions

- **Tauri or Electron?** Tauri would be the first choice on Windows: small, and the
  web code runs as it is. Its webview on macOS and Linux is WebKit, where the save
  window is expected to be missing, so saving would need native code. Electron
  brings its own Chromium, at a cost of around 100 MB, and should behave the same
  everywhere.
- **One app or two?** One app with two windows works, with one installer and one
  update path.
- **Which system first?** Windows.
- **Signing, updates and CI?** From documentation, not tried: Apple charges
  [99 USD a year](https://cran.r-project.org/web/packages/shinyelectron/vignettes/code-signing.html),
  and Microsoft's signing service costs
  [about 10 USD a month](https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options),
  for individuals in the USA and Canada only. CI would need a build machine for
  each system.

## Things to know

- **A site under a sub-path broke the editor's empty-screen icon.**
  `EmptyState.tsx` loaded `/icon.svg` from the top of the site. Fixed in
  [#124](https://github.com/SkylerBurger/panelwalker/issues/124).
- **WebView2 can give a page a real file handle** for a path
  (`CreateWebFileSystemFileHandle`), which would let the viewer open files as it does
  when installed from a browser. The API exists; the prototype's use of it was not
  run.

## When to look again

- Saving to the opened file is needed outside Chromium browsers.
- People want a download that does not depend on a website or a browser.
- A feature needs system access that browsers do not give.

## Suggested follow-ups

1. A fullscreen button in the editor and the viewer
   ([#123](https://github.com/SkylerBurger/panelwalker/issues/123)).
2. Done: make the editor installable, as the viewer is
   ([#124](https://github.com/SkylerBurger/panelwalker/issues/124)).
