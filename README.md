# panelwalker

[![CI](https://github.com/SkylerBurger/panelwalker/actions/workflows/ci.yml/badge.svg)](https://github.com/SkylerBurger/panelwalker/actions/workflows/ci.yml)

An open-source, cell-by-cell ("guided view") reader and editor for CBZ comics.

**[Read the sample comic](https://skylerburger.github.io/panelwalker/viewer/?sample)** · [Open the viewer](https://skylerburger.github.io/panelwalker/viewer/) · [Open the editor](https://skylerburger.github.io/panelwalker/editor/) · [User guide](https://skylerburger.github.io/panelwalker/guide/)

![The viewer moving through a comic page: each cell zooms in, then changes shape into the next one.](site/guided-playback.gif)

- **Editor** ([apps/editor](apps/editor/README.md)): open a CBZ, draw cell boundaries (box or polygon) on single pages or two-page spreads, set their order, preview, and save.
- **Viewer** ([apps/viewer](apps/viewer/README.md)): plays the walkthrough back. Each cell is cropped, zoomed to fit, and animated into the next with a smooth pan/zoom and shape morph.
- **Format**: the walkthrough lives _inside_ the CBZ as `walkthrough.json`, so the comic stays a normal CBZ that any reader can open.

Both apps run in the browser and work offline after the first visit. You can install them from the browser on desktop and Android. Your comics stay on your device. See [docs/PLAN.md](docs/PLAN.md) for the design and what comes next.

## Development

You need Node 24 and pnpm.

- `pnpm install`, then `pnpm dev` starts the editor on http://localhost:5173 and the viewer on http://localhost:5174.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm size` are the checks CI runs.
- `pnpm build:site` builds the [hosted site](https://skylerburger.github.io/panelwalker/) into `dist/site`: the landing page and the [user guide](site/guide) from `site/`, with the two apps beside each other below it. `pnpm preview:site` serves it on http://localhost:4180/panelwalker/. CI publishes it from `main`.
- `pnpm guide:media` retakes the user guide's pictures and clips. See [what each one shows](scripts/guide-media/README.md).

## Sample comics

The viewer's sample is "The Fable of Daedalus & Icarus" from Power Comics no. 1 (1945), believed to be in the public domain in the United States. See [its credits](apps/viewer/public/sample-credits.txt). panelwalker's license does not cover it.

For testing, `pnpm samples` writes four generated comics to `/samples/` at the repo root (git-ignored; running it again overwrites them):

- `sample-walkthrough.cbz`: 8 numbered pages, an unused page, a wide page, two spreads, a gutter-crossing cell and a full-page cell. Opens with no notices.
- `sample-quirky.cbz`: the same, with flaws that give four notices (an ignored part, a repeated id, a missing page, a resized page).
- `sample-rtl.cbz`: the same pages read right to left, with cells placed and ordered for RTL. Opens with no notices.
- `sample-plain.cbz`: the same 8 pages with no walkthrough.

## License

Copyright (C) 2026 Skyler Burger.

panelwalker's code is licensed under the [GNU Affero General Public License, version 3](LICENSE) (AGPL-3.0-only). You can use, change and share it. If you pass on a changed version, or let people use one over a network, you have to offer them its source under the same license.

**The file format is free for everyone.** Any app can read and write `walkthrough.json`, including closed-source and paid ones, without asking and without credit. The [format specification](docs/walkthrough-format.md) and its [JSON Schema](packages/format/schema/walkthrough-0.1.schema.json) are in the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). panelwalker claims no rights in the walkthroughs you make.

The sample comic is not covered by either license. See [its credits](apps/viewer/public/sample-credits.txt).
