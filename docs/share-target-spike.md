# Share Menu Spike (CW-130)

Can the installed web viewer open a comic from Android's Share menu?

**Recommendation: yes, ship it with the web launch.** It works from several apps,
whether the viewer is closed or already open, and with a 3 GB comic. Chrome on
Android does not let a web app open files when they are tapped, so this is the
closest the web viewer gets to that.

## How it was measured

- Pixel 7 Pro (12 GB RAM), Android 17, Chrome 159, December 2026.
- The built viewer, served by `vite preview` and installed from
  `http://localhost:4173` through `adb reverse`.
- The large comics were stored (not compressed) 1988x3056 PNGs of noise, about
  18 MB a page: far heavier than real pages.
- Free storage and memory were sampled about once a second for the whole phone,
  so short spikes can be missed. Chrome's own memory was not measured.

## Results

### The viewer is listed in the Share menu

Installing from `localhost` is enough: Chrome builds a real Android package
(WebAPK) for it, with the Share entry. No public HTTPS address is needed to test.
The entry comes from the manifest at install time, so reinstall after changing
`share_target`.

Android matches on the MIME type, not on the file name. The manifest lists four,
and Android registered them all:

- `application/x-cbz`: what both apps whose shares were logged sent.
- `application/vnd.comicbook+zip`: the registered type.
- `application/zip` and `application/octet-stream`: for apps that do not know
  `.cbz`. No share in the test used them. The cost is that the viewer is also
  listed for other zips and unknown files, which it answers with "That file is not
  a comic book".

### How the file gets to the viewer

A share is a `POST`, which only the service worker can read.
[`share-target.js`](../apps/viewer/public/share-target.js) is loaded into the
generated worker with Workbox's `importScripts`. It keeps the file in a cache and
redirects to the viewer, which takes the file, deletes the stored copy and opens
it ([`shared-comic.ts`](../apps/viewer/src/shared-comic.ts)). Moving to
`injectManifest` would have meant owning the offline caching and updates too, for
one request.

With the viewer already open, the shared comic replaces the open one. The
manifest's `focus-existing`, which desktop file opening uses, does not get in the
way.

### Large comics work, but take a while

| Comic           | Share to first page | Of that, before the viewer's page exists |
| --------------- | ------------------- | ---------------------------------------- |
| 1 GB, 57 pages  | 10 s                | 9 s                                      |
| 3 GB, 168 pages | 35 s                | 34 s                                     |

Until the worker answers, Android's launch splash is all there is to see. Most of
that time is `request.formData()`, which reports no progress. Answering first and
counting megabytes on the viewer's own splash works in a test, and is left for
[#132](https://github.com/SkylerBurger/panelwalker/issues/132).

### Storage: two copies, then one, then none

- While it is received, a comic takes about twice its size (6 GB for the 3 GB
  one). One copy remains while it is open, and the space came back afterwards.
- Delete the cache **entry**, not the whole cache. Chrome kept the space of a
  deleted cache in use: three 20 MB shares took 61 MB. Deleting the entry frees it
  at once, and the file the viewer took stays readable.
- If the app is closed during a share, its comic can be left behind. The worker
  deletes leftovers over a minute old when the viewer starts or another comic is
  shared. Each share has its own key, so two close together do not mix.

The phone's available memory fell to 2.5 GB at its lowest, while the 3 GB comic
was being received, and was back above 5 GB with the comic open.

### Failures

| Case                                | What the reader sees                                     |
| ----------------------------------- | -------------------------------------------------------- |
| Not a comic, or damaged             | "That file is not a comic book (.cbz) or it is damaged." |
| Android does not let Chrome read it | "The shared comic could not be received."                |
| Storing it fails (unit test only)   | "The shared comic could not be received."                |

### Bundle size

The viewer went from 61.5 to 61.8 KB of its 62.0 KB budget. The worker script is
not counted.

## Not tested

- Other phones, Android versions and browsers.
- A phone that is really out of storage.
