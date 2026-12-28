import {
  listFromHandle,
  listFromInput,
  readComics,
  type Comic,
  type FoundFile,
  type ScanResult,
} from "./scan.ts";
import {
  forgetEverything,
  loadComics,
  loadHandle,
  saveComics,
  saveHandle,
} from "./store.ts";

declare global {
  interface Window {
    // Chromium only, so TypeScript's DOM types leave it out.
    showDirectoryPicker(): Promise<FileSystemDirectoryHandle>;
  }
  interface FileSystemHandle {
    queryPermission(): Promise<PermissionState>;
    requestPermission(): Promise<PermissionState>;
  }
}

const byId = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

const pickButton = byId<HTMLButtonElement>("pick");
const againButton = byId<HTMLButtonElement>("again");
const compareButton = byId<HTMLButtonElement>("compare");
const combineBox = byId<HTMLInputElement>("combine");
const forgetButton = byId<HTMLButtonElement>("forget");
const fallbackInput = byId<HTMLInputElement>("fallback");
const concurrencySelect = byId<HTMLSelectElement>("concurrency");
const copyButton = byId<HTMLButtonElement>("copy");
const status = byId("status");
const canPick = "showDirectoryPicker" in window;

let report = "";
let coverUrls: string[] = [];
let savedHandle: FileSystemDirectoryHandle | undefined;
/** What the browser said about the saved folder, before any prompt. */
let accessOnLoad: PermissionState | "no saved folder" = "no saved folder";

function show({ comics, failures, phases }: ScanResult): void {
  const rows = phases.map(({ phase, items, ms }) => {
    const row = document.createElement("tr");
    const each = items > 0 ? (ms / items).toFixed(1) : "-";
    for (const text of [phase, String(items), ms.toFixed(0), each]) {
      row.insertCell().textContent = text;
    }
    return row;
  });
  byId("phases")
    .querySelector("tbody")!
    .replaceChildren(...rows);
  byId("phases").hidden = false;

  byId("failures").replaceChildren(
    ...failures.map(({ path, phase, message }) => {
      const item = document.createElement("li");
      item.textContent = `${path} (${phase}): ${message}`;
      return item;
    }),
  );
  showComics(comics);
}

function showComics(comics: Comic[]): void {
  coverUrls.forEach((url) => URL.revokeObjectURL(url));
  coverUrls = [];
  const sorted = comics.toSorted((a, b) =>
    a.path.localeCompare(b.path, undefined, { numeric: true }),
  );
  byId("comics").replaceChildren(
    ...sorted.map(({ title, pages, walkthrough, cover }) => {
      const item = document.createElement("li");
      if (cover) {
        const url = URL.createObjectURL(cover);
        coverUrls.push(url);
        const image = document.createElement("img");
        image.src = url;
        image.alt = "";
        item.append(image);
      }
      item.append(`${title}, ${pages} pages${walkthrough ? ", guided" : ""}`);
      return item;
    }),
  );
}

const emptyResult = (): ScanResult => ({
  comics: [],
  failures: [],
  phases: [],
  reads: { directory: 0, cover: 0 },
});

async function scan(
  method: string,
  list: (result: ScanResult) => Promise<FoundFile[]>,
): Promise<void> {
  pickButton.disabled = fallbackInput.disabled = true;
  againButton.disabled = forgetButton.disabled = true;
  compareButton.disabled = true;
  copyButton.hidden = true;
  const result = emptyResult();
  const combineReads = combineBox.checked;
  const concurrency = Number(concurrencySelect.value);
  try {
    status.textContent = "Listing files…";
    const start = performance.now();
    const files = await list(result);
    const ms = performance.now() - start;
    result.phases.push({ phase: "list files", items: files.length, ms });

    await readComics(files, await loadComics(), result, {
      concurrency,
      combineReads,
      onProgress(phase, done, total) {
        status.textContent = `${phase}: ${done} of ${total}`;
      },
    });
    const saveStart = performance.now();
    await saveComics(result.comics);
    const saveMs = performance.now() - saveStart;
    const saved = result.comics.length;
    result.phases.push({ phase: "save", items: saved, ms: saveMs });
    const total = performance.now() - start;
    result.phases.push({ phase: "total", items: files.length, ms: total });

    const { comics, changes, failures, phases } = result;
    const summary = {
      method,
      concurrency,
      combineReads,
      reads: result.reads,
      userAgent: navigator.userAgent,
      installed: matchMedia("(display-mode: standalone)").matches,
      accessOnLoad,
      comics: comics.length,
      walkthroughs: comics.filter((comic) => comic.walkthrough).length,
      covers: comics.filter((comic) => comic.cover).length,
      coverBytes: comics.reduce(
        (sum, { cover }) => sum + (cover?.size ?? 0),
        0,
      ),
      changes: changes && {
        unchanged: changes.unchanged,
        added: changes.added.length,
        changed: changes.changed.length,
        moved: changes.moved.length,
        removed: changes.removed.length,
      },
      failures,
      phases: phases.map((phase) => ({ ...phase, ms: Math.round(phase.ms) })),
    };
    report = JSON.stringify(summary, null, 2);
    show(result);
    copyButton.hidden = false;
    status.textContent =
      `Done: ${summary.comics} comics, ${summary.walkthroughs} guided, ` +
      `${summary.covers} covers, ${failures.length} failures, ` +
      `${(total / 1000).toFixed(1)} s. Since last time: ` +
      Object.entries(summary.changes ?? {})
        .map(([kind, count]) => `${count} ${kind}`)
        .join(", ") +
      ".";
  } catch (error) {
    status.textContent = `Failed: ${String(error)}`;
  } finally {
    pickButton.disabled = !canPick;
    fallbackInput.disabled = forgetButton.disabled = false;
    againButton.disabled = compareButton.disabled = !savedHandle;
  }
}

/** Separate and combined reads, in an order that evens out file caching. */
const COMPARE_RUNS = [
  { combineReads: false, concurrency: 4 },
  { combineReads: true, concurrency: 4 },
  { combineReads: true, concurrency: 4 },
  { combineReads: false, concurrency: 4 },
  { combineReads: true, concurrency: 8 },
  { combineReads: true, concurrency: 16 },
];
const COMPARE_COMICS = 100;

/** Reads the same comics in full several times. Saves nothing. */
async function compare(handle: FileSystemDirectoryHandle): Promise<void> {
  const buttons = [pickButton, againButton, compareButton, forgetButton];
  for (const button of [...buttons, fallbackInput]) button.disabled = true;
  copyButton.hidden = true;
  // Keeps the screen on: a phone slows down pages it cannot show.
  const lock = await navigator.wakeLock?.request("screen").catch(() => null);
  try {
    status.textContent = "Listing files…";
    const all = (await listFromHandle(handle, []))
      .filter(({ path }) => !path.startsWith("Broken/"))
      .sort((a, b) => (a.path < b.path ? -1 : 1));
    const step = Math.max(1, all.length / COMPARE_COMICS);
    const files = Array.from(
      { length: Math.min(COMPARE_COMICS, all.length) },
      (_, index) => all[Math.floor(index * step)]!,
    );
    const runs = [];
    for (const [index, run] of COMPARE_RUNS.entries()) {
      const result = emptyResult();
      const start = performance.now();
      await readComics(files, [], result, {
        ...run,
        onProgress(phase, done, total) {
          status.textContent =
            `Run ${index + 1} of ${COMPARE_RUNS.length}, ` +
            `${phase}: ${done} of ${total}`;
        },
      });
      runs.push({
        ...run,
        covers: result.comics.filter(({ cover }) => cover).length,
        failures: result.failures.length,
        reads: result.reads,
        total: Math.round(performance.now() - start),
        ...Object.fromEntries(
          result.phases.map(({ phase, ms }) => [phase, Math.round(ms)]),
        ),
      });
    }
    const installed = matchMedia("(display-mode: standalone)").matches;
    const { userAgent } = navigator;
    report = JSON.stringify(
      { compare: files.length, userAgent, installed, accessOnLoad, runs },
      null,
      1,
    );
    copyButton.hidden = false;
    status.textContent =
      "Done: " +
      runs
        .map(
          ({ combineReads, concurrency, total }) =>
            `${combineReads ? "combined" : "separate"} x${concurrency} ` +
            `${(total / 1000).toFixed(1)} s`,
        )
        .join(", ") +
      ".";
  } catch (error) {
    status.textContent = `Failed: ${String(error)}`;
  } finally {
    await lock?.release();
    for (const button of [...buttons, fallbackInput]) button.disabled = false;
  }
}

async function scanHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  await saveHandle(handle);
  savedHandle = handle;
  await scan("showDirectoryPicker", ({ failures }) =>
    listFromHandle(handle, failures),
  );
}

/** Shows the saved library, and says whether its folder can still be read. */
async function restore(): Promise<void> {
  const start = performance.now();
  const comics = await loadComics();
  if (comics.length > 0) showComics(comics);
  const ms = performance.now() - start;
  savedHandle = await loadHandle();
  if (savedHandle) accessOnLoad = await savedHandle.queryPermission();
  againButton.disabled = compareButton.disabled = !savedHandle;
  if (comics.length === 0 && !savedHandle) return;
  status.textContent =
    `Showed ${comics.length} saved comics in ${ms.toFixed(0)} ms. ` +
    `Folder access on load: ${accessOnLoad}.`;
}

pickButton.disabled = !canPick;
byId("support").textContent = canPick
  ? `This browser has showDirectoryPicker, ${
      "FileSystemObserver" in window ? "and" : "but not"
    } FileSystemObserver.`
  : "No showDirectoryPicker here: use the fallback.";

pickButton.addEventListener("click", async () => {
  try {
    await scanHandle(await window.showDirectoryPicker());
  } catch (error) {
    // Closing the picker rejects too.
    status.textContent = `No folder picked: ${String(error)}`;
  }
});

/** Runs `work` on the saved folder, asking for access first if needed. */
async function withSavedFolder(
  work: (handle: FileSystemDirectoryHandle) => Promise<void>,
): Promise<void> {
  if (!savedHandle) return;
  try {
    const access = await savedHandle.requestPermission();
    if (access === "granted") await work(savedHandle);
    else status.textContent = `Folder access: ${access}.`;
  } catch (error) {
    status.textContent = `Could not ask for access: ${String(error)}`;
  }
}

againButton.addEventListener("click", () => withSavedFolder(scanHandle));
compareButton.addEventListener("click", () => withSavedFolder(compare));

forgetButton.addEventListener("click", async () => {
  await forgetEverything();
  location.reload();
});

fallbackInput.addEventListener("change", async () => {
  const files = Array.from(fallbackInput.files ?? []);
  fallbackInput.value = "";
  await scan("webkitdirectory", () => Promise.resolve(listFromInput(files)));
});

copyButton.addEventListener("click", async () => {
  await navigator.clipboard.writeText(report);
  status.textContent = "Results copied.";
});

await restore();

// Lets an automated check scan a folder without the browser's own dialog.
Object.assign(window, { spike: { scanHandle, compare, report: () => report } });
