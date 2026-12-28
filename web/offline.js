// Install a complete release before switching. Never navigate an open game:
// a private seat exists only in the tab that claimed it.
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      await cache.addAll(
        files.map((url) => new Request(url, { cache: "reload" })),
      );
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      // Keep one previous release for a tab starting its computer worker offline.
      const older = (await caches.keys()).filter(
        (key) => key.startsWith("cines-") && key !== version,
      );
      for (const key of older.slice(0, -1)) await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);

async function board(request) {
  // Check the small entry page on navigation. Its version selects all code
  // and styles, even if this worker still belongs to an earlier release.
  try {
    const response = await fetch(request, {
      cache: "no-cache",
      signal: AbortSignal.timeout(2500),
    });
    if (response.ok) {
      const html = await response.clone().text();
      const script = html.match(/src="(\/play\.js\?v=([0-9a-f]{16}))"/);
      if (script && files.includes(script[1])) return response;
      if (script) {
        // Installation uses one atomic addAll. A newer index alone cannot
        // prove that its code and rules are available after a dropped link.
        const installed = await caches.match("/", {
          cacheName: "cines-" + script[2],
        });
        if (installed) return installed;
      }
    }
  } catch {
    // Offline or slow connection. Use the last complete installation.
  }
  return (await caches.match("/", { cacheName: version })) || Response.error();
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const path = url.pathname + url.search;
  if (request.mode === "navigate" && (path === "/" || path === "/?update")) {
    event.respondWith(board(request));
    return;
  }
  if (/^\/engines\/19\.0\.2\/stockfish-19-lite-single\.(js|wasm)$/.test(path)) {
    event.respondWith(
      (async () => {
        const hit = await caches.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.status === 200 && !response.redirected) {
          const copy = response.clone();
          // Caching is optional. A full store must not prevent online play.
          try {
            await (await caches.open(version)).put(request, copy);
          } catch {}
        }
        return response;
      })(),
    );
    return;
  }
  if (files.includes(path)) {
    event.respondWith(
      caches
        .match(request, { cacheName: version })
        .then((hit) => hit || fetch(request)),
    );
  } else if (
    /^\/(computer\.js|study\.js|rules\.wasm|openings\.tsv|puzzles\.tsv)(\?v=[0-9a-f]{16})?$/.test(
      path,
    )
  ) {
    event.respondWith(
      caches.match(request).then((hit) => hit || fetch(request)),
    );
  }
});
