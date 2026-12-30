# @panelwalker/cbz

Opens a CBZ (a ZIP of page images), lists its pages in reading order, and reads
single pages on demand. It never loads the whole archive. It also reads the
root `walkthrough.json` and writes a copy of the CBZ with a new one. The entry
name is exported as `WALKTHROUGH_ENTRY` (`"walkthrough.json"`).

Built on [zip.js](https://gildas-lormeau.github.io/zip.js/) (`BlobReader`).

```ts
import { openCbz } from "@panelwalker/cbz";

const cbz = await openCbz(file); // a File or Blob
for (const page of cbz.pages) {
  console.log(page.index, page.path, page.mimeType, page.uncompressedSize);
}

const size = await cbz.readPageSize(cbz.pages[0]); // { width, height } | undefined
const blob = await cbz.readPage(cbz.pages[0]); // Blob with the page's MIME type
await cbz.close();
```

Saving a walkthrough needs `openWritableCbz`:

```ts
import { openWritableCbz } from "@panelwalker/cbz";

const cbz = await openWritableCbz(file);
const parsed = await cbz.readWalkthrough(); // ParseResult | undefined
const saved = await cbz.writeWalkthrough(walkthrough); // a new CBZ Blob
```

## API

### `openCbz(blob, options?)`

Returns `Promise<Cbz>`. Rejects with `CbzError` `invalid-zip` if the blob is not
a readable ZIP.

`OpenCbzOptions`:

- `maxPageBytes`: the largest page, in uncompressed bytes, that `readPage` (and
  `readPageSize`) will extract. Checked against the declared size and again
  while extracting, so a lying header cannot get past it. Defaults to
  `DEFAULT_MAX_PAGE_BYTES` (64 MiB). Must be a finite number >= 0 (`0` is
  allowed); anything else makes `openCbz` reject with a `RangeError`.

### `Cbz`

- `pages: readonly CbzPage[]`: the pages in reading order.
- `readPage(page)`: resolves a `Blob` of the page's bytes, typed with its MIME
  type. `page` is a `CbzPage` or its `path`. The CRC is checked.
  The Blob holds the bytes in memory, even for stored pages, so it stays
  readable if the archive file changes afterwards.
- `readPageSize(page)`: resolves a `PageSize`, or `undefined` if the format is
  unknown or the header cannot be read. Same argument as `readPage`.
- `hashPage(page)`: resolves the lowercase hex SHA-256 of the page's
  uncompressed bytes, as used by the walkthrough `sha256` field. Reads the page
  like `readPage`, so it rejects with the same errors.
- `fingerprint()`: resolves a lowercase hex SHA-256 identifying the book's
  pages: it hashes `cbz-fp-1\n` plus one line per page (the entries in `pages`
  only, so `walkthrough.json` and other files are left out), sorted by path, as
  `path<TAB>uncompressed size<TAB>CRC-32 in 8 hex digits`. It reads only the
  central directory, never page bytes, and stays the same when
  `writeWalkthrough` changes `walkthrough.json`. An entry with no CRC-32 counts
  as `-` in place of it. Rejects with `closed`.
- `hasWalkthrough()`: `true` if the archive has a file entry at the root named
  `walkthrough.json`, matched case-insensitively (spec 2.1). Nested names do
  not count. Safe to call after `close()`.
- `readWalkthrough()`: resolves the root `walkthrough.json` (exact name
  preferred if several case-variants exist, else the first in central-directory
  order) parsed by
  `@panelwalker/format` as a `ParseResult`, or `undefined` if there is no such
  entry. Unreadable JSON or invalid content resolves to a failure `ParseResult`
  instead of throwing. Rejects like `readPage` (`page-too-large`,
  `corrupt-page`, `unsupported-page`, `closed`).
- `close()`: releases the reader. Reads started after it reject with `closed`.
  Reads already in progress when `close()` is called finish normally (or fail
  with their own error, such as `corrupt-page`).

### `openWritableCbz(blob, options?)`

Like `openCbz`, with the same options and errors, but returns
`Promise<WritableCbz>`: a `Cbz` plus `writeWalkthrough`. It is separate so that
apps that only read, such as the viewer, do not bundle the ZIP writer.

### `writeWalkthrough`

`writeWalkthrough(walkthrough, options?)` resolves a new CBZ `Blob` whose root
`walkthrough.json` is `walkthrough`; the source is not modified.

- Replaces every root `walkthrough.json` entry, whatever its case, with one
  lowercase `walkthrough.json`, or adds one. Every other entry (pages,
  directories, nested `walkthrough.json` files) and the archive comment are
  copied raw, without recompression. If several entries share a filename, only
  the last copy is kept (matching how pages are read).
- Copies `ComicInfo.xml` raw too, unless `pageOrder` changes which pages there
  are or their order. Then the one at the root (in any case) is updated:
  - Every `<Page Image="n">` keeps referring to the same page, and the entries
    are put in page order, which ComicRack reads as the reading order.
  - The entry of a removed page is dropped. An added page gets its entry from
    `addedPageEntries`, or else a plain one if every old page had an entry.
  - `<PageCount>`, if there is one, becomes the number of pages.
  - Nothing else in it changes. It is copied raw instead if it can't be read, is
    not UTF-8, is malformed, or has a page position that is missing or out of
    range. The same goes if it may count other pages than ours: its `<PageCount>`
    is not the number of pages, or the CBZ has images that are not in `pages`,
    such as `.bmp`. It never fails the write.
- Validates `walkthrough` with the format package's `WritableWalkthroughSchema`
  first, before any page is read; an invalid one rejects with
  `invalid-walkthrough`. Besides the structure, it requires every view page to
  be listed in `pages`, unique `pages[].file`, and unique ids across views and
  cells.
- Unless `fingerprints` is `false`, it recomputes `sha256` for every file listed
  in `walkthrough.pages`, one at a time, on a copy. This includes files that are
  not in `pages`, such as `.bmp` images. The argument is not mutated. Exceptions:
  - A file larger than `maxPageBytes`, or a non-page file that cannot be read
    (encrypted or corrupt), is written without `sha256`. Any existing value is
    dropped, because it cannot be checked.
  - A file that is not in the CBZ, or the root `walkthrough.json` itself, is
    kept as it is (its existing `sha256`, if any, untouched).
- With `fingerprints: false` the walkthrough is written as given.
- Resolves a `Blob`; a streaming output is not offered yet.
- Rejects with `closed`, `invalid-walkthrough`, `unsupported-page` or
  `corrupt-page` for a page that cannot be read, or `write-failed` if building
  the archive fails. Do not call `close()` while a write is in progress.

`WriteWalkthroughOptions`:

- `fingerprints`: default `true`. See above.
- `pageOrder`: the paths of all pages to save, each once, in reading order: the
  CBZ's own and `addedPages`, without `removedPages`.
  Pages are renamed to sort that way, in the CBZ and in the walkthrough, and
  their data is copied raw. The existing names are reused in the new order and
  each page keeps its own extension. If those names would clash or sort wrongly,
  every page gets a plain number instead. Renaming changes `fingerprint()`.
  Page entries in `ComicInfo.xml` are updated (see above). Rejects with a
  `RangeError` if a page is missing, unknown or repeated.
- `addedPages`: new pages to add, as a map from path to image `Blob`. Needs a
  `pageOrder` that says where they go. Rejects with a `RangeError` if a path is
  not a page path or is already a page.
- `addedPageEntries`: the `<Page>` elements that `addedPages` get in
  `ComicInfo.xml`, by path. `comicInfoEntries()` gives those of the open CBZ, so
  a page that is removed and later added back can keep its entry.
- `removedPages`: paths of pages to leave out. Needs a `pageOrder` without them.
  One that the walkthrough lists stays listed, as a missing file. Rejects with a
  `RangeError` if one is not a page.
- `reservedNames`: more names not to give to a renamed page. Missing files that
  the walkthrough lists are always avoided.

`pageRenames(walkthrough, pageOrder, options?)` returns the names such a write uses, as a
map from old to new path, and `renamePages(walkthrough, renames)` applies them to
a walkthrough. Pass `pageRenames` the same `addedPages`, `removedPages` and
`reservedNames` as the write.

### Blank pages

`blankPageImage({ width, height }, "white" | "black")` makes a small PNG of one
color. `insertedPageName(pageOrder, index, taken?)` picks a name for it that sorts
between its neighbors where possible (`012a.png` after `012.jpg`), so that adding
it renames no other page.

### `CbzPage`

| Field              | Meaning                                                               |
| ------------------ | --------------------------------------------------------------------- |
| `path`             | Raw entry filename inside the archive.                                |
| `index`            | Position in reading order, 0-based.                                   |
| `mimeType`         | `image/jpeg`, `image/png`, `image/gif`, `image/webp` or `image/avif`. |
| `uncompressedSize` | Declared size of the page in bytes.                                   |

### `PageSize`

`{ width: number; height: number }` in pixels, as a browser would display the
image.

### `CbzError`

An `Error` with a `code: CbzErrorCode`. The original error, if any, is in
`cause`.

| Code                  | When                                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `invalid-zip`         | `openCbz`: the blob is not a valid ZIP.                                                                                                                            |
| `page-not-found`      | `readPage` / `readPageSize`: no page has that path.                                                                                                                |
| `page-too-large`      | `readPage`: the page is over `maxPageBytes`, by its declared size or while extracting.                                                                             |
| `corrupt-page`        | `readPage` / `readPageSize`: the entry could not be extracted, or its CRC is wrong.                                                                                |
| `unsupported-page`    | `readPage` / `readPageSize`: the entry is encrypted or uses a compression method zip.js cannot decompress (it handles stored, deflate and deflate64).              |
| `closed`              | A read started after `close()`.                                                                                                                                    |
| `invalid-walkthrough` | `writeWalkthrough`: the walkthrough fails `WritableWalkthroughSchema`, including the write-side rules (`cause` is the Zod error with the issues); no page is read. |
| `write-failed`        | `writeWalkthrough`: building the new archive failed.                                                                                                               |

## Which entries are pages

An entry is a page if its extension (case-insensitive) is one of `jpg`, `jpeg`,
`png`, `gif`, `webp` or `avif`. Skipped:

- directories,
- anything under `__MACOSX`,
- any path segment starting with `.` (such as `._001.jpg`),
- every other file (`ComicInfo.xml`, `walkthrough.json`, `Thumbs.db`, ...).

If two entries have the same path, the last one wins.

## Reading order

Pages are sorted by full path, segment by segment. `.` segments are ignored,
so `./001.jpg` sorts like `001.jpg`. At each segment:

1. If one path's segment is its last (a file) and the other's is a folder (more
   segments follow), the file comes first, whatever the names. So `cover.jpg`
   comes before `Ch01/...`, and `Ch01/cover.jpg` before `Ch01/Extras/...`.
2. Otherwise the segments are compared naturally and case-insensitively, so
   `page2` comes before `page10` and `Ch2/` before `Ch10/`.
3. If two folder names tie only by case (`Ch1`, `ch1`), they are ordered by
   plain code-unit comparison, so each folder's pages stay together.

Files that still tie are ordered by plain comparison of the full path, so the
order is deterministic.

## Laziness

- `openCbz` (and `openWritableCbz`) reads only the end of the ZIP and the central directory. That
  is one read of about 64 KiB when the directory fits in it, as it nearly always
  does. Small reads cost about as much as large ones on Android, so fewer is
  faster.
- `readPage` reads one entry. A stored page takes one direct read of its local
  header and data together (two if the header has an unusually long extra
  field); a compressed page streams through zip.js. Nothing is cached, and cost does not grow with how many pages were
  read before.
- `readPageSize` reads as little of the entry as it can (see below).
- zip.js web workers are turned off per instance, and zip.js's global
  configuration is not touched.

## `readPageSize`

- Parses the image header only; no decoding. Supports PNG, GIF, WebP and JPEG.
- JPEG EXIF orientation 5 to 8 swaps width and height, to match how browsers
  display the image.
- AVIF resolves `undefined`.
- It gives up (resolves `undefined`) if the header is not found within the
  first 1 MiB of the page (an internal limit, or `maxPageBytes` if smaller).
- It stops as soon as the header is parsed. Stored pages are read straight from
  the archive: the local header plus 4 KiB first, then reads that grow ×4
  (16 KiB, 64 KiB, 256 KiB, 1 MiB) and fetch only new bytes, so a PNG, GIF or
  WebP page costs about 4 KiB. Compressed pages stream through zip.js, which
  reads chunks of about 256 KiB, so they may read well past the header. The CRC
  is not checked.
- A stored page larger than `maxPageBytes` resolves `undefined`.
- If a stored entry's local header looks wrong, it falls back to the zip.js
  path, which reports the error.

## Decoding

`readPage` returns a `Blob`. Decoding it (for example to an `ImageBitmap`) and
caching the result is the player's job.

## Development

```sh
pnpm test        # vitest
pnpm typecheck
pnpm build       # tsc -p tsconfig.build.json
```

`src/large-cbz.test.ts` builds a 320-page, ~10 MiB stored archive and checks
how many bytes open and each `readPage` read.
