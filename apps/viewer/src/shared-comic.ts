/** The names here are also in public/share-target.js, which stores the file. */
const CACHE_NAME = "shared-comic";

/**
 * Takes the comic the service worker stored, and deletes the stored copy.
 * Rejects if there is none, or if the share failed (the key is then "failed").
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
