// Minimal online-only service worker (Phase 5, P5-T2, U6).
// Network pass-through for every request; zero offline data or asset storage.
// Navigation failures show a clean self-contained offline notice.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

const OFFLINE_NOTICE =
  '<!doctype html><html lang="en-AU"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  "<title>Offline</title>" +
  "<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#000;color:#fff;" +
  "font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}" +
  "main{max-width:22rem}p{line-height:1.5;color:#c9c9c9}</style></head>" +
  "<body><main><h1>You are offline</h1>" +
  "<p>Calorie Tracker needs an internet connection. Check your connection and try again.</p>" +
  "</main></body></html>";

self.addEventListener("fetch", (event) => {
  event.respondWith(
    fetch(event.request).catch(() => {
      const request = event.request;
      const isNavigation =
        request.mode === "navigate" || request.destination === "document";
      if (isNavigation) {
        return new Response(OFFLINE_NOTICE, {
          status: 503,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
          },
        });
      }
      return Response.error();
    }),
  );
});
