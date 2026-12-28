/** The names here are also in public/share-target.js, which stores the file. */
const CACHE_NAME = "shared-comic";

/**
 * Whether this page was opened to show a comic shared from another app. Clears
 * the mark from the address, so a reload does not look for the comic again.
 */
export function consumeShareLaunch(
  w: Pick<Window, "location" | "history"> = window,
): boolean {
  const url = new URL(w.location.href);
  if (!url.searchParams.has("share")) return false;
  url.searchParams.delete("share");
  w.history.replaceState(w.history.state, "", url);
  return true;
}

/**
 * Takes the comic the service worker stored, and deletes the stored copy.
 * Rejects if there is none, which is also how a failed share ends up.
 */
export async function takeSharedComic(
  storage: Pick<CacheStorage, "open" | "delete"> = caches,
): Promise<File> {
  const cache = await storage.open(CACHE_NAME);
  try {
    const [stored] = await cache.matchAll();
    if (!stored) throw new Error("No shared comic was stored");
    const name = decodeURIComponent(stored.headers.get("X-File-Name") ?? "");
    return new File([await stored.blob()], name);
  } finally {
    await storage.delete(CACHE_NAME);
  }
}
