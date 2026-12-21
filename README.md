# cellwalker

[![CI](https://github.com/SkylerBurger/cellwalker/actions/workflows/ci.yml/badge.svg)](https://github.com/SkylerBurger/cellwalker/actions/workflows/ci.yml)

An open-source, cell-by-cell ("guided view") reader and editor for CBZ comics.

- **Editor**: open a CBZ, draw cell boundaries (box or polygon) on single pages or two-page spreads, set their order, preview, and save.
- **Viewer** ([apps/viewer](apps/viewer/README.md)): plays the walkthrough back. Each cell is cropped, zoomed to fit, and animated into the next with a smooth pan/zoom and shape morph.
- **Format**: the walkthrough lives _inside_ the CBZ as `walkthrough.json`, so the comic stays a normal CBZ that any reader can open.

Status: planning. See [docs/PLAN.md](docs/PLAN.md).

## Sample comics

`pnpm samples` writes four generated comics to `/samples/` at the repo root (git-ignored; running it again overwrites them):

- `sample-walkthrough.cbz`: 8 numbered pages, an unused page, a wide page, two spreads, a gutter-crossing cell and a full-page cell. Opens with no notices.
- `sample-quirky.cbz`: the same, with flaws that give four notices (an ignored part, a repeated id, a missing page, a resized page).
- `sample-rtl.cbz`: the same pages read right to left, with cells placed and ordered for RTL. Opens with no notices.
- `sample-plain.cbz`: the same 8 pages with no walkthrough.
