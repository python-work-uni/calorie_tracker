import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

// Phase 5 / P5-T2 (AC-1, AC-4; U6).
// Covers P5-AC-3: minimal online-only /sw.js service worker (network
// pass-through + clean self-contained offline navigation notice, zero
// caching), client registration wired from src/app/layout.tsx without
// breaking dev/e2e, manifest/installability invariants, and /sw.js public
// at scope "/" through src/proxy.ts.
// Contracts assumed: see TASKS.md "Contracts and assumptions adopted at
// /acceptance (Phase 5)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");
const swPath = path.join(root, "public/sw.js");

function assertSwSourceExists() {
  assert.ok(
    existsSync(swPath),
    "public/sw.js must exist (P5-T2 minimal online-only service worker)",
  );
  return readFileSync(swPath, "utf8");
}

function loadServiceWorker(src) {
  const listeners = new Map();
  const state = {
    skipWaitingCalled: false,
    claimCalled: false,
    fetched: [],
    networkMode: "online",
  };
  const networkBody = "network response body";
  const sandbox = {
    console,
    Response,
    Request,
    Headers,
    URL,
    Promise,
    setTimeout,
    clearTimeout,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    skipWaiting() {
      state.skipWaitingCalled = true;
      return Promise.resolve();
    },
    clients: {
      claim() {
        state.claimCalled = true;
        return Promise.resolve();
      },
    },
    location: { origin: "https://calorie-phase5.test" },
    registration: {},
    fetch(request) {
      state.fetched.push(request);
      if (state.networkMode === "offline") {
        return Promise.reject(new TypeError("Failed to fetch (simulated offline)"));
      }
      return Promise.resolve(
        new Response(networkBody, {
          status: 200,
          headers: { "content-type": "text/plain", "x-from": "network" },
        }),
      );
    },
  };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(src, context, { filename: "public/sw.js" });

  async function dispatchLifecycle(type) {
    const waits = [];
    const event = {
      waitUntil(promise) {
        waits.push(Promise.resolve(promise));
      },
    };
    for (const fn of listeners.get(type) ?? []) fn(event);
    await Promise.all(waits);
  }

  async function dispatchFetch(request) {
    let responded = null;
    const waits = [];
    const event = {
      request,
      respondWith(promise) {
        responded = Promise.resolve(promise);
      },
      waitUntil(promise) {
        waits.push(Promise.resolve(promise));
      },
    };
    const handlers = listeners.get("fetch") ?? [];
    assert.ok(handlers.length > 0, "public/sw.js must register a fetch event listener");
    for (const fn of handlers) fn(event);
    assert.ok(responded, "service worker fetch listener must call event.respondWith(...)");
    const response = await responded;
    await Promise.allSettled(waits);
    return response;
  }

  return { state, listeners, dispatchLifecycle, dispatchFetch, networkBody };
}

test("P5-AC-3/AC-1/AC-4/U6/P5-T2: public/sw.js is a minimal cache-free service worker with skipWaiting, clients.claim, network pass-through, and offline navigation notice", async () => {
  const src = assertSwSourceExists();

  assert.match(src, /skipWaiting\s*\(/, "service worker install must call skipWaiting() (P5-T2)");
  assert.match(src, /clients\.claim\s*\(/, "service worker activate must call clients.claim() (P5-T2)");
  assert.match(src, /addEventListener\(\s*["']fetch["']/, "service worker must register a fetch handler");
  assert.ok(
    !/\bcaches\b/.test(src) && !/CacheStorage/.test(src) && !/\bcache\s*\.\s*(put|add|addAll|match|open)/i.test(src),
    "service worker must be online-only: zero caches/CacheStorage/cache.put/add/match usage (P5-T2)",
  );
  assert.ok(
    !/(precache|workbox|manifest\.json.*assets|urlsToCache)/i.test(src),
    "service worker must not contain any precache asset list (zero offline caching)",
  );

  const sw = loadServiceWorker(src);

  await sw.dispatchLifecycle("install");
  assert.equal(sw.state.skipWaitingCalled, true, "install event must call skipWaiting()");
  await sw.dispatchLifecycle("activate");
  assert.equal(sw.state.claimCalled, true, "activate event must call clients.claim()");

  // Online fetch is passed straight through with no caching.
  sw.state.networkMode = "online";
  const onlineResponse = await sw.dispatchFetch({
    url: "https://calorie-phase5.test/api/entries",
    method: "GET",
    mode: "cors",
    destination: "",
    headers: new Headers(),
  });
  assert.equal(onlineResponse.status, 200);
  assert.equal(await onlineResponse.text(), sw.networkBody, "fetch handler must return the network response unchanged");
  assert.equal(sw.state.fetched.length >= 1, true, "fetch handler must call network fetch");

  // Offline navigation gets a clean, self-contained HTML offline notice.
  sw.state.networkMode = "offline";
  const offlineResponse = await sw.dispatchFetch({
    url: "https://calorie-phase5.test/",
    method: "GET",
    mode: "navigate",
    destination: "document",
    headers: new Headers(),
  });
  assert.equal(offlineResponse.status, 503, "offline navigation must return HTTP 503 offline notice");
  const contentType = offlineResponse.headers.get("content-type") ?? "";
  assert.match(contentType, /text\/html/i, "offline navigation notice must be HTML");
  const html = await offlineResponse.text();
  assert.match(html, /offline|internet|connection/i, "offline notice must mention offline/connection");
  assert.ok(
    !/<link\b/i.test(html) && !/<script\b[^>]*\bsrc=/i.test(html) && !/https?:\/\//i.test(html),
    "offline notice must be self-contained with no external assets/URLs",
  );
});

test("P5-AC-3/P5-T2/U6: client service-worker registration is mounted from src/app/layout.tsx behind a browser support guard, and manifest keeps standalone PWA invariants", () => {
  const layout = readRel("src/app/layout.tsx");

  function walkTsx(dir) {
    const out = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkTsx(full));
      else if (entry.name.endsWith(".tsx")) out.push(full);
    }
    return out;
  }
  const tsxFiles = walkTsx(path.join(root, "src"));
  const candidate = tsxFiles.find((file) => {
    const src = readFileSync(file, "utf8");
    return (
      /["']use client["']/.test(src) &&
      /serviceWorker/.test(src) &&
      /register\s*\(\s*["'`]\/sw\.js["'`]/.test(src)
    );
  });
  assert.ok(
    candidate,
    'a "use client" component under src/ must register "/sw.js" via navigator.serviceWorker.register (P5-T2)',
  );
  const componentSrc = readFileSync(candidate, "utf8");
  const relFromApp = path.relative(path.join(root, "src/app"), candidate).split(path.sep).join("/");
  const moduleBase = relFromApp.replace(/\.tsx$/, "");
  const relFromSrc = path.relative(path.join(root, "src"), candidate).split(path.sep).join("/");
  const importBase = relFromSrc.replace(/\.tsx$/, "");
  assert.match(componentSrc, /serviceWorker\s+in\s+navigator|navigator\.serviceWorker/, "registration must guard browser support");
  assert.match(
    componentSrc,
    /register\s*\(\s*["'`]\/sw\.js["'`]\s*,\s*\{\s*scope\s*:\s*["'`]\/["'`]\s*\}/,
    'registration must call navigator.serviceWorker.register("/sw.js", { scope: "/" })',
  );
  const importsComponent =
    layout.includes(`"./${moduleBase}"`) ||
    layout.includes(`'./${moduleBase}'`) ||
    layout.includes(`"@/${importBase}"`) ||
    layout.includes(`'@/${importBase}'`) ||
    new RegExp(`from\\s+["']${escaped(relFromApp)}["']`).test(layout);
  assert.ok(
    importsComponent,
    `src/app/layout.tsx must import the service-worker registration component (${relFromSrc})`,
  );
  const componentName =
    componentSrc.match(/export\s+default\s+function\s+(\w+)/)?.[1] ??
    componentSrc.match(/export\s+default\s+(\w+)\s*;/) ?.[1] ??
    componentSrc.match(/export\s+function\s+(\w+)/)?.[1];
  assert.ok(componentName, "service-worker registration component must export a component");
  assert.match(
    layout,
    new RegExp(`<${componentName}\\b`),
    "src/app/layout.tsx must render the service-worker registration component",
  );

  // Manifest invariants (AC-1).
  const manifestSrc = readRel("src/app/manifest.ts");
  assert.match(manifestSrc, /display:\s*["']standalone["']/, "manifest must keep display: standalone");
  assert.match(manifestSrc, /start_url:\s*["']\/["']/, "manifest must keep start_url: '/'");
  assert.match(manifestSrc, /["']\/icon-192\.png["'][\s\S]{0,120}192x192/, "manifest must include 192x192 icon");
  assert.match(manifestSrc, /["']\/icon-512\.png["'][\s\S]{0,120}512x512/, "manifest must include 512x512 icon");
  assert.match(manifestSrc, /theme_color\s*:/, "manifest must keep theme_color");
  assert.match(manifestSrc, /background_color\s*:/, "manifest must keep background_color");
  assert.ok(
    !/offline/i.test(manifestSrc),
    "manifest must make no offline-data claims (AC-4 online-only)",
  );
});

test("P5-AC-3/P5-AC-4/P5-T2/P5-T3: /sw.js is a public proxy path, icons/manifest remain public, and sw.js is not coupled to server secrets", () => {
  const src = assertSwSourceExists();
  const proxy = readRel("src/proxy.ts");
  assert.match(
    proxy,
    /["']\/sw\.js["']/,
    "src/proxy.ts must treat /sw.js as public so browsers can fetch it unauthenticated (P5-T2)",
  );
  for (const asset of ["/manifest.webmanifest", "/icon-192.png", "/icon-512.png"]) {
    assert.ok(proxy.includes(`"${asset}"`) || proxy.includes(`'${asset}'`), `proxy must keep ${asset} public`);
  }
  assert.ok(
    !/SUPABASE_SERVICE_ROLE_KEY|APP_PASSCODE_HASH|OPENCODE_GO_API_KEY|OPENROUTER_API_KEY|TAVILY_API_KEY|FIRECRAWL_API_KEY/.test(src),
    "service worker must not reference server-only secret env names (AC-3)",
  );
  assert.ok(
    !/\bfetch\s*\([^)]*\/api\//.test(src.replace(/\s+/g, " ")) || !/caches/i.test(src),
    "service worker must not cache API responses",
  );
});
