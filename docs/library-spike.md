# Comic Library Spike (CW-143)

Can the viewer offer a library: the reader picks a folder, and panelwalker shows the
comics in it, ready to open?

**Recommendation: yes, in the web viewer, on desktop and Android.** No Capacitor app
is needed. Saved covers show at once on every visit. New comics are listed by file
name first, and their covers fill in as they are read. A first scan of 300 comics
takes about 9 seconds on a desktop and about a minute on a phone, so it must run in
the background and keep what it has done. On Android the reader has to allow the
folder again on each visit.

Comics stay on the reader's device. Only small covers and details are saved, in the
browser.

## How it was measured

- A desktop with Windows and Chrome 159, and a Pixel 7 Pro with Android 17, Chrome 159
  and Chrome Beta 161, December 2026.
- 300 generated comics (3.2 GB) in nested folders, on each device's own storage:
  mostly 20 to 36 pages, with full-size covers (1988x3056, mostly JPEG of about
  650 KB). A quarter were compressed and 60 had a walkthrough. The folder also held
  4 broken comics and some other files.
- A standalone test page that reads comics with the `cbz` package, one kind of work
  at a time, 4 files at once. Covers are saved as JPEGs 240 pixels wide.
- The phone reached the page at `http://localhost:5190` through `adb reverse`.
- Most times are from a single run, and the files had been copied to the device not
  long before, so the system may still have had some in memory.

The test page and the comic generator are on the branch
[`CW-143_library-prototype`](https://github.com/SkylerBurger/panelwalker/tree/CW-143_library-prototype/spikes/library),
which is kept but not merged.

## Results

### Reading files is slow on Android

Every scan found all 300 comics and all 60 walkthroughs, and reported the 4 broken
files without stopping. "Combined" is explained below.

| Step                 | Desktop   | Pixel, separate reads (Beta 161) | Pixel, combined reads (159) |
| -------------------- | --------- | -------------------------------- | --------------------------- |
| List the files       | 0.04 s    | 2.2 s                            | 1.6 s                       |
| Open the files       | 0.05 s    | 9.0 s                            | 7.3 s                       |
| Read ZIP directories | 0.2 s     | 38.9 s                           | 18.5 s                      |
| Read cover pages     | 0.7 s     | 42.8 s                           | 21.4 s                      |
| Shrink the covers    | 8.1 s     | 12.4 s                           | 12.7 s                      |
| **First scan**       | **9.2 s** | **105.4 s**                      | **61.6 s**                  |
| **Repeat scan**      | **0.2 s** | **9.7 s**                        | not measured                |

On the desktop, nearly all the time goes to shrinking covers. On the phone, most of
it goes to reading files.

### Fewer reads, not smaller ones

On the phone, a read of 64 KB or less took about as long as one of 650 KB. Opening a
comic and reading its cover took four reads at the time, and two were avoidable:

- The first read fetches the last 64 KB of the file, which nearly always holds the
  whole ZIP directory. The directory is then read again.
- The cover's 30-byte ZIP header is read on its own, before the cover.

The same 100 comics on the Pixel in Chrome 159, two runs each, with the separate
reads first and last to even out file caching:

| Average               | Separate (4 reads) | Combined (2 reads) |
| --------------------- | ------------------ | ------------------ |
| Reading ZIP and cover | 23.5 s             | 12.7 s             |
| Whole scan            | 31.2 s             | 20.5 s             |

With combined reads, 8 files at once took 18.9 s and 16 took 21.5 s, one run each, so
more than 4 gains little.

### After the change to `cbz`

[#154](https://github.com/SkylerBurger/panelwalker/issues/154) then built this into the
`cbz` package. The old and new code were timed on one page, on the Pixel in Chrome 159
with 4 files at once, in the order old, new, new, old. Averages of the two runs each,
for a sample of 100 files:

| Step                 | Old code   | New code   | Change   |
| -------------------- | ---------- | ---------- | -------- |
| Read ZIP directories | 17.9 s     | 7.8 s      | -56%     |
| Read cover pages     | 17.1 s     | 9.9 s      | -42%     |
| **Both reads**       | **35.1 s** | **17.8 s** | **-49%** |
| **Whole scan**       | **43.5 s** | **26.1 s** | **-40%** |

- Every sound comic was opened with one read. Stored covers took one read, and the 23
  compressed covers still took two.
- Two of the 100 files were among the broken ones, and failed with both versions.
- The sample was not the same as in the spike's comparison above, and the old code was
  slower this time, so compare within a table and not between them.

### Access lasts on the desktop, not on Android

What the browser said about the saved folder when the page was opened again:

| Where                                         | Access                 |
| --------------------------------------------- | ---------------------- |
| Desktop, in a tab                             | Asks again             |
| Desktop, in a tab, after allowing it for good | Lasts                  |
| Desktop, installed                            | Lasts (see note)       |
| Pixel, installed from Chrome Beta 161         | Asks again, every time |

Note: access had already been allowed for good in the tab before the page was
installed. Chrome's documentation says that
[installed apps keep access](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api)
on their own, but this test does not show it separately.

## The issue's questions

- **Folder access:** `showDirectoryPicker` works in Chrome on the desktop and on
  Android. Firefox and Safari
  [do not have it](https://web.dev/articles/files/open-a-directory). They get
  `<input webkitdirectory>`, which lists the same files for one visit only, so the
  reader picks the folder again each time. The saved library still shows before that.
  The fallback was tried only in headless Chromium.
- **Coming back:** the folder handle is kept in IndexedDB, so the reader never has to
  find the folder again. On the desktop, access can last. On Android, it takes a tap
  and a prompt on each visit.
- **Android:** it works in Chrome and in the installed web app. A native app might
  avoid the prompt and the slow reads, but that was not tried, and neither is reason
  enough to wait for one.
- **Speed:** see above. File names are known within about 2 seconds even on the
  phone, so the list should not wait for covers.
- **Storage:** the folder handle, and per comic its path, size, date, page count,
  fingerprint, whether it has a walkthrough, and a small cover. 300 covers take about
  2 MB. The next scan reads only files whose path, size or date is different. A new
  path with the fingerprint of a missing comic is a move, and keeps its cover.
- **Bundle size:** the library has to load on demand. The viewer is at 62.1 KB of its
  63 KB budget. This was not built. The first build ticket has to prove it with
  `pnpm size`, which counts every built file today, so it also has to learn to
  measure code that is loaded on demand separately.
- **What it shows:** cover, title and whether the comic has a walkthrough. The title
  is the file name, since a walkthrough has none. Reading progress can be found by
  fingerprint, which the viewer already uses for reading positions. It saves only a
  step or page number, though, so it would also have to save how many there are, and
  it keeps only the last 200 comics.

## What to build

1. **Combine reads in `cbz`** ([#154](https://github.com/SkylerBurger/panelwalker/issues/154)): use the ZIP directory from the first read, and read a
   stored page together with its header. The spike only did this in a wrapper on the
   test page. Done since; see [the results](#after-the-change-to-cbz).
2. **The library** ([#155](https://github.com/SkylerBurger/panelwalker/issues/155)): pick a folder, list the comics, open one. Loaded on demand, with
   the fallback for browsers without `showDirectoryPicker`.
3. **Saved library and rescans** ([#156](https://github.com/SkylerBurger/panelwalker/issues/156)): show saved comics at once, ask for access where it
   is needed, and look for changes in the background. Save during the scan, so that
   closing the viewer halfway loses little. Comics that cannot be read are listed, not
   hidden.
4. **Reading progress** on each comic ([#157](https://github.com/SkylerBurger/panelwalker/issues/157)).

## Not tested

- Firefox and Safari, including on iPhone and iPad.
- Real comics from a reader's own folder, more than 304 files, SD cards and network
  drives.
- Folder access after restarting the device, rather than only the browser.
- Memory use. The test page reads covers in groups of 50 to limit it.
- `FileSystemObserver`, which could report changes while the library is open.
- Shrinking covers in a worker, which would keep the page responsive during a scan.
