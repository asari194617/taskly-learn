/* global config */
const { pages, flight, assets, fonts, revision, id } = config;
const cacheName = `taskly-learn-shell-${id}`;
const optionalFonts = new Set(fonts);

self.addEventListener("install", (event) => {
  event.waitUntil(prepare());
});

async function prepare() {
  const cache = await caches.open(cacheName);
  try {
    const shell = await fetch("/learn-offline-shell.json", {
      credentials: "include",
      redirect: "error",
    });
    if (!shell.ok) throw new Error("Learn shell unavailable");
    const bundle = await shell.json();
    if (bundle.id !== id) throw new Error("Learn shell revision differs");
    await Promise.all(
      [...pages, ...flight].map((url) => {
        const body = bundle.files[url];
        if (typeof body !== "string") throw new Error("Learn shell incomplete");
        const headers = new Headers();
        for (const name of [
          "Content-Security-Policy",
          "Referrer-Policy",
          "X-Content-Type-Options",
          "X-Frame-Options",
          "X-Robots-Tag",
          "Permissions-Policy",
        ]) {
          const value = shell.headers.get(name);
          if (value) headers.set(name, value);
        }
        const document = pages.includes(url);
        headers.set(
          "Content-Type",
          document ? "text/html; charset=utf-8" : "text/plain; charset=utf-8",
        );
        if (!document && revision) headers.set("X-Nextjs-Deployment-Id", revision);
        return cache.put(url, new Response(body, { headers }));
      }),
    );
    // The shell costs one session check. The remaining requests use public,
    // immutable assets, with bounded fan-out on mobile connections.
    for (let i = 0; i < assets.length; i += 12) {
      await Promise.all(
        assets.slice(i, i + 12).map(async (url) => {
          const response = await fetch(url, { redirect: "error" });
          if (!response.ok) throw new Error("Learn asset unavailable");
          await cache.put(url, response);
        }),
      );
    }
  } catch (error) {
    await caches.delete(cacheName);
    throw error;
  }
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("taskly-learn-shell-") && name !== cacheName) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (assets.includes(path)) {
    event.respondWith(cached(path).then((response) => response ?? fetch(request)));
    return;
  }
  if (request.destination === "font" && !url.search && optionalFonts.has(path)) {
    event.respondWith(loadFont(event, path));
    return;
  }
  const deployment = request.headers.get("X-Deployment-Id");
  if (
    (request.mode === "navigate" && pages.includes(path)) ||
    (flight.includes(path) &&
      request.headers.get("RSC") === "1" &&
      (!deployment || deployment === revision))
  ) {
    event.respondWith(networkFirst(request, path));
  }
});

self.addEventListener("message", (event) => {
  if (event.data?.type !== "warm-fonts" || !Array.isArray(event.data.paths)) return;
  const paths = new Set(event.data.paths.slice(0, 64));
  event.waitUntil(warmFonts(paths).catch(() => undefined));
});

async function warmFonts(paths) {
  const cache = await caches.open(cacheName);
  await Promise.all(
    [...paths]
      .filter((path) => optionalFonts.has(path))
      .map(async (path) => {
        if (await cache.match(path)) return;
        // Copy fonts already available in the browser without making network requests.
        const response = await fetch(path, {
          cache: "only-if-cached",
          mode: "same-origin",
          redirect: "error",
        }).catch(() => undefined);
        if (response && isFont(response)) await cache.put(path, response);
      }),
  );
}

async function loadFont(event, path) {
  const cache = await caches.open(cacheName).catch(() => undefined);
  const cachedFont = await cache?.match(path).catch(() => undefined);
  if (cachedFont) return cachedFont;
  const response = await fetch(event.request, { redirect: "error" });
  if (cache && isFont(response)) {
    event.waitUntil(cache.put(path, response.clone()).catch(() => undefined));
  }
  return response;
}

function isFont(response) {
  return response.ok && response.headers.get("Content-Type")?.split(";")[0] === "font/woff2";
}

async function cached(path) {
  return (await caches.open(cacheName)).match(path);
}

async function networkFirst(request, path) {
  try {
    const response = await fetch(request);
    if (![500, 502, 503, 504, 520, 521, 522, 523, 524].includes(response.status)) return response;
    const shell = await cached(path);
    if (!shell) return response;
    await response.body?.cancel();
    return shell;
  } catch (error) {
    const shell = await cached(path);
    if (shell) return shell;
    throw error;
  }
}
