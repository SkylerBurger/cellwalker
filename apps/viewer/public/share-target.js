// Loaded by the generated service worker (`importScripts` in vite.config.ts).
// A comic shared from another app arrives as a POST, which a page cannot read:
// this keeps the file in a cache and sends the viewer to pick it up there.
// src/shared-comic.ts is the other half, and uses the same names.
self.addEventListener("fetch", (event) => {
  const { method, url } = event.request;
  const target = new URL("share-target", self.registration.scope);
  if (method !== "POST" || new URL(url).pathname !== target.pathname) return;
  event.respondWith(receiveSharedComic(event.request));
});

async function receiveSharedComic(request) {
  const viewer = new URL("./", self.registration.scope);
  try {
    // First, so a share that fails cannot leave an older comic behind.
    await caches.delete("shared-comic");
    const file = (await request.formData()).get("comic");
    if (!(file instanceof File)) throw new Error("No file was shared");
    const cache = await caches.open("shared-comic");
    await cache.put(
      new URL("shared-comic", viewer),
      new Response(file, {
        headers: { "X-File-Name": encodeURIComponent(file.name) },
      }),
    );
    viewer.searchParams.set("share", "ready");
  } catch (error) {
    console.error(error);
    viewer.searchParams.set("share", "failed");
  }
  return Response.redirect(viewer.href, 303);
}
