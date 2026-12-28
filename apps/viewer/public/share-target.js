// Loaded by the generated service worker (`importScripts` in vite.config.ts).
// A comic shared from another app arrives as a POST, which a page cannot read:
// this keeps the file in a cache and sends the viewer to pick it up there.
// src/shared-comic.ts is the other half, and uses the same names.
self.addEventListener("fetch", (event) => {
  const { method, mode } = event.request;
  const url = new URL(event.request.url);
  const target = new URL("share-target", self.registration.scope);
  if (method === "POST" && url.pathname === target.pathname) {
    event.respondWith(receiveSharedComic(event.request));
  } else if (mode === "navigate") {
    event.waitUntil(deleteLeftovers(url.searchParams.get("share")));
  }
});

async function receiveSharedComic(request) {
  const viewer = new URL("./", self.registration.scope);
  try {
    await deleteLeftovers(null); // It may need the space.
    const file = (await request.formData()).get("comic");
    if (!(file instanceof File)) throw new Error("No file was shared");
    // Its own key, so that shares close together cannot mix up.
    const key = `${Date.now()}-${crypto.randomUUID()}`;
    const cache = await caches.open("shared-comic");
    await cache.put(
      `shared-comic/${key}`,
      new Response(file, {
        headers: { "X-File-Name": encodeURIComponent(file.name) },
      }),
    );
    viewer.searchParams.set("share", key);
  } catch (error) {
    console.error(error);
    viewer.searchParams.set("share", "failed");
  }
  return Response.redirect(viewer.href, 303);
}

/**
 * Deletes comics no viewer came for, as when the app is closed during a share.
 * One stored in the last minute may still have its viewer on the way, and
 * `opening` is the key of the one being opened now.
 */
async function deleteLeftovers(opening) {
  try {
    const cache = await caches.open("shared-comic");
    for (const request of await cache.keys()) {
      const key = request.url.split("/").pop();
      const age = Date.now() - parseInt(key, 10);
      if (key !== opening && age > 60_000) await cache.delete(request);
    }
  } catch (error) {
    console.error(error); // The next start tries again.
  }
}
