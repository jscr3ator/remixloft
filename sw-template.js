// Lets a visited site reopen without a connection. The build fills in the two lists; see vite.config.ts.
const CACHE = "remixloft-app-__VERSION__", SOUNDS = "remixloft-sounds";
const FILES = __FILES__, ENTRY = "__ENTRY__";
// A missing file comes back as the home page with status 200, most often in the seconds around an update. Saving that would break the app for good.
const real = (r) => r.ok && !r.redirected && !(r.headers.get("content-type") ?? "").includes("html");

self.addEventListener("install", (event) => event.waitUntil((async () => {
  const cache = await caches.open(CACHE), page = await fetch("/", { cache: "no-store" });
  if (!page.ok || page.redirected || !(await page.clone().text()).includes(ENTRY)) throw new Error("This version isn't fully published yet");
  await Promise.all(FILES.map(async (f) => { const r = await fetch(f); if (!real(r)) throw new Error(`Missing ${f}`); await cache.put(f, r); }));
  await cache.put("/", page);
})()));
// A new version waits until it has the only open tab, so an open project never loses files it still needs. Pages come from the network first, so nobody is held back meanwhile.
self.addEventListener("message", (event) => event.waitUntil(self.clients.matchAll({ includeUncontrolled: true, type: "window" }).then((tabs) => (tabs.length < 2 ? self.skipWaiting() : undefined))));
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith("remixloft-app-") && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener("fetch", (event) => {
  const { request } = event, { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== location.origin || pathname.startsWith("/api")) return;
  if (request.mode === "navigate") return event.respondWith(fetch(request).catch(async () => (await caches.match("/", { cacheName: CACHE })) ?? Response.error()));
  const sound = pathname.startsWith("/sounds/");
  if (!sound && !pathname.startsWith("/assets/") && !FILES.includes(pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(sound ? SOUNDS : CACHE), saved = await cache.match(request);
    if (saved) return saved;
    const response = await fetch(request);
    if (real(response)) event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
    return response;
  })());
});
