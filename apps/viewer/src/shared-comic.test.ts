import { beforeEach, describe, expect, it, vi } from "vitest";
import workerScript from "../public/share-target.js?raw";
import { consumeShareLaunch, takeSharedComic } from "./shared-comic.js";

const SCOPE = "https://example.com/viewer/";

/** The parts of CacheStorage the two halves use, kept in memory. */
class FakeCaches {
  readonly stores = new Map<string, Map<string, Response>>();
  async open(name: string): Promise<Cache> {
    const store = this.stores.get(name) ?? new Map<string, Response>();
    this.stores.set(name, store);
    return {
      put: async (url: URL, response: Response) => {
        store.set(url.href, response);
      },
      matchAll: async () => [...store.values()],
    } as unknown as Cache;
  }
  async delete(name: string): Promise<boolean> {
    return this.stores.delete(name);
  }
}

type FetchListener = (event: {
  request: Request;
  respondWith(response: Promise<Response>): void;
}) => void;

let storage: FakeCaches;
let listener: FetchListener;

/** Sends a request to the worker script; undefined if it leaves it alone. */
async function send(request: Request): Promise<Response | undefined> {
  let response: Promise<Response> | undefined;
  listener({ request, respondWith: (r) => (response = r) });
  return response;
}

function share(file?: File): Promise<Response | undefined> {
  const body = new FormData();
  if (file) body.set("comic", file);
  return send(new Request(`${SCOPE}share-target`, { method: "POST", body }));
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

describe("a shared comic", () => {
  it("goes from the worker to the viewer, and is not kept", async () => {
    const response = await share(new File(["pages"], "Zoë #1 100%.cbz"));
    expect(response?.status).toBe(303);
    expect(response?.headers.get("Location")).toBe(`${SCOPE}?share=ready`);

    const file = await takeSharedComic(storage);
    expect(file.name).toBe("Zoë #1 100%.cbz");
    expect(await file.text()).toBe("pages");
    expect(storage.stores.size).toBe(0);
  });

  it("replaces one that was never picked up", async () => {
    await share(new File(["old"], "old.cbz"));
    await share(new File(["new"], "new.cbz"));
    expect((await takeSharedComic(storage)).name).toBe("new.cbz");
  });

  it("fails without a file, leaving no older comic to open", async () => {
    await share(new File(["old"], "old.cbz"));
    const response = await share();
    expect(response?.headers.get("Location")).toBe(`${SCOPE}?share=failed`);
    await expect(takeSharedComic(storage)).rejects.toThrow();
    expect(storage.stores.size).toBe(0);
  });

  it("fails when the file cannot be stored", async () => {
    storage.open = () => Promise.reject(new Error("QuotaExceededError"));
    const response = await share(new File(["x"], "a.cbz"));
    expect(response?.headers.get("Location")).toBe(`${SCOPE}?share=failed`);
  });

  it("leaves other requests alone", async () => {
    const elsewhere = new Request(`${SCOPE}other`, { method: "POST" });
    expect(await send(elsewhere)).toBeUndefined();
    expect(await send(new Request(`${SCOPE}share-target`))).toBeUndefined();
  });
});

describe("consumeShareLaunch", () => {
  function fakeWindow(href: string) {
    const replaceState = vi.fn();
    const w = { location: { href }, history: { state: null, replaceState } };
    return { w: w as unknown as Window, replaceState };
  }

  it("is false for an ordinary start", () => {
    const { w, replaceState } = fakeWindow(SCOPE);
    expect(consumeShareLaunch(w)).toBe(false);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it.each(["ready", "failed"])("clears share=%s", (result) => {
    const { w, replaceState } = fakeWindow(`${SCOPE}?share=${result}`);
    expect(consumeShareLaunch(w)).toBe(true);
    expect(String(replaceState.mock.calls[0]?.[2])).toBe(SCOPE);
  });
});
