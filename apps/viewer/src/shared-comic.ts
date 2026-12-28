/** The names here are also in public/share-target.js, which stores the file. */
const CACHE_NAME = "shared-comic";

/**
 * The key of the shared comic this page was opened to show, "failed" if it could
 * not be received, or null for an ordinary start. Clears it from the address, so
 * a reload does not look for the comic again.
 */
export function consumeShareLaunch(
  w: Pick<Window, "location" | "history"> = window,
): string | null {
  const url = new URL(w.location.href);
  const key = url.searchParams.get("share");
  if (key === null) return null;
  url.searchParams.delete("share");
  w.history.replaceState(w.history.state, "", url);
  return key;
}

/**
 * Takes the comic the service worker stored, and deletes the stored copy.
 * Rejects if there is none, or if the share failed.
 *
 * It deletes the entry, not the cache: Chrome does not give back the space of a
 * deleted cache until later, and a comic can take gigabytes.
 */
export async function takeSharedComic(
  key: string,
  storage: Pick<CacheStorage, "open"> = caches,
): Promise<File> {
  if (key === "failed") throw new Error("The share failed");
  const cache = await storage.open(CACHE_NAME);
  const entry = `shared-comic/${key}`;
  try {
    const stored = await cache.match(entry);
    if (!stored) throw new Error("No shared comic was stored");
    const name = decodeURIComponent(stored.headers.get("X-File-Name") ?? "");
    return new File([await stored.blob()], name);
  } finally {
    await cache.delete(entry);
  }
}
