# Mobile Packaging Spike (CW-18)

Can the viewer ship on phones by wrapping it in [Capacitor](https://capacitorjs.com)?

**Recommendation: yes for Android, with the existing web code.** The plain file
input reads a CBZ lazily inside the Android WebView, so no native file plugin is
needed. The page-turn stutter it found is fixed (CW-68). iOS needs its own device test
first: how it handles picked files is the main risk.

The shell is in [`apps/mobile`](../apps/mobile/README.md).

## How it was measured

- Pixel 7 Pro (12 GB RAM), Android 17, WebView 159, Capacitor 9.2.0, debug build,
  December 2026.
- Test comics from `apps/mobile/scripts/make-large-cbz.mjs`: stored (not
  compressed) 1988x3056 JPEGs of about 2.8 MB, the same pages in every file, so
  only the length differs.
- Each run started with cleared app data and opened the comic through Android's
  file picker, then turned a page about every 350 ms (9 turns in the small comic,
  40 in the others).
- Memory is PSS from `dumpsys meminfo`, for the app process (which includes
  graphics) and the WebView renderer process. It was sampled every few page
  turns, so short spikes can be missed.

## Results

### File size does not affect memory

Three runs each. Open time is the median; memory is the highest value seen.

| Comic             | Open time | App memory | Renderer memory | App storage growth |
| ----------------- | --------- | ---------- | --------------- | ------------------ |
| Nothing open      |           | 212 MB     | 49 MB           |                    |
| 28 MB, 10 pages   | 0.4 s     | 467 MB     | 113 MB          | 4 MB               |
| 497 MB, 175 pages | 2.8 s     | 500 MB     | 123 MB          | 4 MB               |
| 2.2 GB, 790 pages | 11.6 s    | 510 MB     | 136 MB          | 4 MB               |

The file is 79 times larger from the first comic to the last, while memory and
storage stay almost flat. The WebView neither loads nor copies the file, and
files over 2 GiB work.

### Open time grows with the page count

Opening took about 15 ms per page, because the viewer read every page's size
first. A small read costs about 44 ms on its own. With 4 at once it averages
14 ms, and with 8 about 10 ms; 16 and 32 are no faster. The viewer uses 6,
so more parallel reads would gain little. Since CW-71 the viewer shows the first
page without waiting for the other sizes; these times are from before that.

### Every page turn drops frames

Nearly every page decoded caused one frame gap of about 100 ms.
`createImageBitmap` with resize options blocks the main thread. Tested on its own
with one page:

| Decode                       | Time       | Longest frame gap while decoding |
| ---------------------------- | ---------- | -------------------------------- |
| Resized, `high` (used then)  | 191-285 ms | 123-139 ms                       |
| Resized, `low`               | 130-148 ms | 68-87 ms                         |
| Full size                    | 70-75 ms   | 17-25 ms                         |
| Resized, `high`, in a worker | 153-281 ms | 9-24 ms                          |

A worker removes the stutter without the extra memory of full-size pages.

CW-68 moved the decode into a worker. Measured in the app on the same phone, as
the longest frame gap in the 700 ms after each page turn (10 pages of 1988x3056,
three runs of 9 turns each way, alternating):

| Decode in the app        | Median gap | Longest gap |
| ------------------------ | ---------- | ----------- |
| Main thread              | 100 ms     | 117 ms      |
| Worker (used since then) | 25 ms      | 50 ms       |

### Very large pages work

| Page size                  | Decode time (median) | Highest renderer memory |
| -------------------------- | -------------------- | ----------------------- |
| 1988x3056 (6 megapixels)   | 0.2 s                | 136 MB                  |
| 4000x6000 (24 megapixels)  | 0.4 s                | 136 MB                  |
| 8000x12000 (96 megapixels) | 1.1 s                | 888 MB                  |

The last two are single runs. The viewer keeps pages at screen size, so the cost
is in decoding. Holding five full-size 8000x12000 bitmaps (384 MB each) took the
renderer to 1.9 GB without a failure. The test stopped there, so the limit on this
phone was not found, and phones with less memory will have a lower one.

## Things to know

- **No service worker in the shell.** Its install failed because Capacitor
  answers `/favicon.ico` with an empty response. The files already ship inside the
  app, so `build:mobile` leaves the service worker out.
- **The picker offers `.cbz` files** with the viewer's existing `accept` list.
  Android reports them as `application/x-cbz`.
- **A stale file size makes a good comic look damaged.** The WebView uses the size
  Android's media index holds. That was wrong for files indexed while still being
  copied, and they failed to open until they were indexed again.
- **Reading positions are saved** and restored after an app restart.
- **`convertFileSrc` with Range requests looks like a poor fallback.** In
  Capacitor 9.2's `WebViewLocalServer`, the requested end goes into the
  `Content-Range` header but does not limit the stream, and sizes are 32-bit
  integers. This is from reading the source; it was not tested.
- **The empty screen says "drop a .cbz file anywhere on this page"**, which makes
  no sense on a phone.

## iOS (not tested)

iOS builds need a Mac with Xcode. From search results only, to check on a device:

- The document picker is reported to give the web view a temporary _copy_ of the
  file, removed after a while
  ([WebKit bug 228683](https://bugs.webkit.org/show_bug.cgi?id=228683)). A large
  comic would then need its size again in free space, and reading later pages
  could fail once the copy is gone.
- The web content process has a memory limit that apps cannot raise and that
  varies by device
  ([Apple forum thread](https://developer.apple.com/forums/thread/771787)).

If the first point holds, iOS needs a small native plugin that keeps access to the
original file and serves ranged reads to `cbz` through a Blob-like object.

## Suggested follow-ups

1. Decode pages in a worker, to remove the page-turn stutter (done in CW-68).
2. Android release: app icon and splash screen, final app id, signing, back button,
   phone wording on the empty screen, and a check on a low-memory phone.
3. "Open with panelwalker" from other Android apps.
4. Open long comics faster by not waiting for every page size (done in CW-71).
5. iOS spike on a real device, starting with the file picker.
