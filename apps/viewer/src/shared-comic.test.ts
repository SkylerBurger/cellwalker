import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import workerScript from "../public/share-target.js?raw";
import { consumeShareLaunch, takeSharedComic } from "./shared-comic.js";

const SCOPE = "https://example.com/viewer/";

/** The parts of CacheStorage the two halves use, kept in memory. */
class FakeCaches {
  readonly entries = new Map<string, Response>();
  async open(): Promise<Cache> {
    const href = (key: string | Request) =>
      typeof key === "string" ? new URL(key, SCOPE).href : key.url;
    return {
      put: async (key: string, response: Response) => {
        this.entries.set(href(key), response);
      },
      match: async (key: string) => this.entries.get(href(key)),
      delete: async (key: string | Request) => this.entries.delete(href(key)),
      keys: async () => [...this.entries.keys()].map((url) => ({ url })),
    } as unknown as Cache;
  }
}

type FetchListener = (event: {
  request: Request;
  respondWith(response: Promise<Response>): void;
  waitUntil(work: Promise<void>): void;
}) => void;

let storage: FakeCaches;
let listener: FetchListener;

/** Sends a request to the worker script; undefined if it does not answer it. */
async function send(request: Request): Promise<Response | undefined> {
  let response: Promise<Response> | undefined;
  let work: Promise<void> | undefined;
  listener({
    request,
    respondWith: (r) => (response = r),
    waitUntil: (w) => (work = w),
  });
  await work;
  return response;
}

/** Shares a file with the worker; returns what the viewer is opened with. */
async function share(file?: File): Promise<string> {
  const body = new FormData();
  if (file) body.set("comic", file);
  const response = await send(
    new Request(`${SCOPE}share-target`, { method: "POST", body }),
  );
  expect(response?.status).toBe(303);
  const viewer = new URL(response!.headers.get("Location")!);
  expect(viewer.origin + viewer.pathname).toBe(SCOPE);
  return viewer.searchParams.get("share")!;
}

/** Opens a page of the viewer. Node cannot make a navigation request. */
function navigate(search = ""): Promise<Response | undefined> {
  const request = { method: "GET", mode: "navigate", url: SCOPE + search };
  return send(request as Request);
}

beforeEach(() => {
  storage = new FakeCaches();
  const self = {
    registration: { scope: SCOPE },
    addEventListener: (_type: string, l: FetchListener) => (listener = l),
  };
  new Function("self", "caches", "console", workerScript)(self, storage, {
    error: () => {},
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a shared comic", () => {
  it("goes from the worker to the viewer, and is not kept", async () => {
    const key = await share(new File(["pages"], "Zoë #1 100%.cbz"));
    const file = await takeSharedComic(key, storage);
    expect(file.name).toBe("Zoë #1 100%.cbz");
    expect(await file.text()).toBe("pages");
    expect(storage.entries.size).toBe(0);
  });

  it("does not mix with another shared at the same time", async () => {
    const [a, b] = await Promise.all([
      share(new File(["a"], "a.cbz")),
      share(new File(["b"], "b.cbz")),
    ]);
    expect((await takeSharedComic(b, storage)).name).toBe("b.cbz");
    expect((await takeSharedComic(a, storage)).name).toBe("a.cbz");
  });

  it("fails without a file, and does not open an older comic", async () => {
    await share(new File(["old"], "old.cbz"));
    const key = await share();
    expect(key).toBe("failed");
    await expect(takeSharedComic(key, storage)).rejects.toThrow();
    expect(storage.entries.size).toBe(1);
  });

  it("fails when the file cannot be stored", async () => {
    storage.open = () => Promise.reject(new Error("QuotaExceededError"));
    expect(await share(new File(["x"], "a.cbz"))).toBe("failed");
  });

  it("leaves other requests alone", async () => {
    const elsewhere = new Request(`${SCOPE}other`, { method: "POST" });
    expect(await send(elsewhere)).toBeUndefined();
    expect(await send(new Request(`${SCOPE}share-target`))).toBeUndefined();
    expect(await navigate()).toBeUndefined();
  });
});

describe("a comic no viewer came for", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  it("is deleted at the next start, once it is a minute old", async () => {
    await share(new File(["x"], "a.cbz"));
    await navigate();
    expect(storage.entries.size).toBe(1);
    vi.setSystemTime(Date.now() + 61_000);
    await navigate();
    expect(storage.entries.size).toBe(0);
  });

  it("is deleted by the next share", async () => {
    await share(new File(["old"], "old.cbz"));
    vi.setSystemTime(Date.now() + 61_000);
    const key = await share(new File(["new"], "new.cbz"));
    expect(storage.entries.size).toBe(1);
    expect((await takeSharedComic(key, storage)).name).toBe("new.cbz");
  });

  it("is not one that took over a minute to store", async () => {
    const key = await share(new File(["x"], "a.cbz"));
    vi.setSystemTime(Date.now() + 61_000);
    await navigate(`?share=${key}`);
    expect((await takeSharedComic(key, storage)).name).toBe("a.cbz");
  });
});

describe("consumeShareLaunch", () => {
  function fakeWindow(href: string) {
    const replaceState = vi.fn();
    const w = { location: { href }, history: { state: null, replaceState } };
    return { w: w as unknown as Window, replaceState };
  }

  it("is null for an ordinary start", () => {
    const { w, replaceState } = fakeWindow(SCOPE);
    expect(consumeShareLaunch(w)).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });

  it.each(["123-abc", "failed"])("returns and clears share=%s", (result) => {
    const { w, replaceState } = fakeWindow(`${SCOPE}?share=${result}`);
    expect(consumeShareLaunch(w)).toBe(result);
    expect(String(replaceState.mock.calls[0]?.[2])).toBe(SCOPE);
  });
});
