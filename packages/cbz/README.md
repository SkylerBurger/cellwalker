# @cellwalker/cbz

Opens a CBZ (a ZIP of page images), lists its pages in reading order, and reads
single pages on demand. It never loads the whole archive. Reading and writing
the walkthrough entry arrives in CW-7; for now the package only exports its
name, `WALKTHROUGH_ENTRY` (`"walkthrough.json"`).

Built on [zip.js](https://gildas-lormeau.github.io/zip.js/) (`BlobReader`).

```ts
import { openCbz } from "@cellwalker/cbz";

const cbz = await openCbz(file); // a File or Blob
for (const page of cbz.pages) {
  console.log(page.index, page.path, page.mimeType, page.uncompressedSize);
}

const size = await cbz.readPageSize(cbz.pages[0]); // { width, height } | undefined
const blob = await cbz.readPage(cbz.pages[0]); // Blob with the page's MIME type
await cbz.close();
```

## API

### `openCbz(blob, options?)`

Returns `Promise<Cbz>`. Rejects with `CbzError` `invalid-zip` if the blob is not
a readable ZIP.

`OpenCbzOptions`:

- `maxPageBytes`: the largest page, in uncompressed bytes, that `readPage` (and
  `readPageSize`) will extract. Checked against the declared size and again
  while extracting, so a lying header cannot get past it. Defaults to
  `DEFAULT_MAX_PAGE_BYTES` (64 MiB).

### `Cbz`

- `pages: readonly CbzPage[]`: the pages in reading order.
- `readPage(page)`: resolves a `Blob` of the page's bytes, typed with its MIME
  type. `page` is a `CbzPage` or its `path`. The CRC is checked.
- `readPageSize(page)`: resolves a `PageSize`, or `undefined` if the format is
  unknown or the header cannot be read. Same argument as `readPage`.
- `close()`: releases the reader. Later calls reject with `closed`.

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

| Code             | When                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------- |
| `invalid-zip`    | `openCbz`: the blob is not a valid ZIP.                                                |
| `page-not-found` | `readPage` / `readPageSize`: no page has that path.                                    |
| `page-too-large` | `readPage`: the page is over `maxPageBytes`, by its declared size or while extracting. |
| `corrupt-page`   | `readPage` / `readPageSize`: the entry could not be extracted, or its CRC is wrong.    |
| `closed`         | Any read after `close()`.                                                              |

## Which entries are pages

An entry is a page if its extension (case-insensitive) is one of `jpg`, `jpeg`,
`png`, `gif`, `webp` or `avif`. Skipped:

- directories,
- anything under `__MACOSX`,
- any path segment starting with `.` (such as `._001.jpg`),
- every other file (`ComicInfo.xml`, `walkthrough.json`, `Thumbs.db`, ...).

If two entries have the same path, the last one wins.

## Reading order

Pages are sorted by full path, segment by segment (folders first by name, then
the file name). Each segment is compared naturally and case-insensitively, so
`page2` comes before `page10` and `Ch2/` before `Ch10/`. A shorter path sorts
before a longer one that shares its prefix. Ties are broken by plain string
comparison, so the order is deterministic.

## Laziness

- `openCbz` reads only the end of the ZIP and the central directory. No page
  data is read.
- `readPage` reads one entry. Nothing is cached, and cost does not grow with
  how many pages were read before.
- `readPageSize` reads as little of the entry as it can (see below).
- zip.js web workers are turned off per instance, and zip.js's global
  configuration is not touched.

## `readPageSize`

- Parses the image header only; no decoding. Supports PNG, GIF, WebP and JPEG.
- JPEG EXIF orientation 5 to 8 swaps width and height, to match how browsers
  display the image.
- AVIF resolves `undefined`.
- It stops as soon as the header is parsed, but zip.js reads in chunks of about
  256 KiB, so it may read more than the header. The CRC is not checked.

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
