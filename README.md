# cellwalker

[![CI](https://github.com/SkylerBurger/cellwalker/actions/workflows/ci.yml/badge.svg)](https://github.com/SkylerBurger/cellwalker/actions/workflows/ci.yml)

An open-source, cell-by-cell ("guided view") reader and editor for CBZ comics.

- **Editor**: open a CBZ, draw cell boundaries (box or polygon) on single pages or two-page spreads, set their order, preview, and save.
- **Viewer**: plays the walkthrough back. Each cell is cropped, zoomed to fit, and animated into the next with a smooth pan/zoom and shape morph.
- **Format**: the walkthrough lives _inside_ the CBZ as `walkthrough.json`, so the comic stays a normal CBZ that any reader can open.

Status: planning. See [docs/PLAN.md](docs/PLAN.md).
