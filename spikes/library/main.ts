import {
  listFromHandle,
  listFromInput,
  readComics,
  type Comic,
  type FoundFile,
  type ScanResult,
} from "./scan.ts";

declare global {
  interface Window {
    // Chromium only, so TypeScript's DOM types leave it out.
    showDirectoryPicker(): Promise<FileSystemDirectoryHandle>;
  }
}

const byId = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

const pickButton = byId<HTMLButtonElement>("pick");
const fallbackInput = byId<HTMLInputElement>("fallback");
const concurrencySelect = byId<HTMLSelectElement>("concurrency");
const copyButton = byId<HTMLButtonElement>("copy");
const status = byId("status");
const canPick = "showDirectoryPicker" in window;

let report = "";
let coverUrls: string[] = [];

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

async function scan(
  method: string,
  list: (result: ScanResult) => Promise<FoundFile[]>,
): Promise<void> {
  pickButton.disabled = fallbackInput.disabled = true;
  copyButton.hidden = true;
  const result: ScanResult = { comics: [], failures: [], phases: [] };
  const concurrency = Number(concurrencySelect.value);
  try {
    status.textContent = "Listing files…";
    const start = performance.now();
    const files = await list(result);
    const ms = performance.now() - start;
    result.phases.push({ phase: "list files", items: files.length, ms });

    await readComics(files, result, {
      concurrency,
      onProgress(phase, done, total) {
        status.textContent = `${phase}: ${done} of ${total}`;
      },
    });
    const total = performance.now() - start;
    result.phases.push({ phase: "total", items: files.length, ms: total });

    const { comics, failures, phases } = result;
    const summary = {
      method,
      concurrency,
      userAgent: navigator.userAgent,
      installed: matchMedia("(display-mode: standalone)").matches,
      comics: comics.length,
      walkthroughs: comics.filter((comic) => comic.walkthrough).length,
      covers: comics.filter((comic) => comic.cover).length,
      coverBytes: comics.reduce(
        (sum, { cover }) => sum + (cover?.size ?? 0),
        0,
      ),
      failures,
      phases: phases.map((phase) => ({ ...phase, ms: Math.round(phase.ms) })),
    };
    report = JSON.stringify(summary, null, 2);
    show(result);
    copyButton.hidden = false;
    status.textContent =
      `Done: ${summary.comics} comics, ${summary.walkthroughs} guided, ` +
      `${summary.covers} covers, ${failures.length} failures, ` +
      `${(total / 1000).toFixed(1)} s.`;
  } catch (error) {
    status.textContent = `Failed: ${String(error)}`;
  } finally {
    pickButton.disabled = !canPick;
    fallbackInput.disabled = false;
  }
}

const scanHandle = (handle: FileSystemDirectoryHandle): Promise<void> =>
  scan("showDirectoryPicker", ({ failures }) =>
    listFromHandle(handle, failures),
  );

pickButton.disabled = !canPick;
byId("support").textContent = canPick
  ? "This browser has showDirectoryPicker."
  : "No showDirectoryPicker here: use the fallback.";

pickButton.addEventListener("click", async () => {
  try {
    await scanHandle(await window.showDirectoryPicker());
  } catch (error) {
    // Closing the picker rejects too.
    status.textContent = `No folder picked: ${String(error)}`;
  }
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

// Lets an automated check scan a folder without the browser's own dialog.
Object.assign(window, { spike: { scanHandle, report: () => report } });
