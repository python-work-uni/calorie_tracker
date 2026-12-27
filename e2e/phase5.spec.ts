import { test, expect } from "@playwright/test";
import type { APIRequestContext, APIResponse, Page } from "@playwright/test";

// Phase 5 e2e (P5-T2, P5-T3; repo AGENTS/SPEC P5-AC-3/4/5). Dev fallback
// passcode "changeme" (no APP_PASSCODE_HASH in dev).
// Covers:
// - Public PWA assets (/sw.js 200 + cache-free online-only SW, manifest
//   standalone invariants, 192/512 icons) accessible unauthenticated.
// - Route-family unauthenticated matrix: `/` redirect to /login, `/login`
//   public, API routes 401 UNAUTHORIZED for missing/bogus/revoked cookies
//   with no data/secret/stack leaks, /api/auth/login 401 on bad passcode,
//   /api/auth/logout revocation.
// - Session cookie flags (HttpOnly, SameSite=Lax, Path=/, Max-Age=15552000),
//   logout revocation, and passcode-change revocation of all sessions.

const SECRET_NAMES = [
  "OPENCODE_GO_API_KEY",
  "OPENROUTER_API_KEY",
  "TAVILY_API_KEY",
  "FIRECRAWL_API_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "APP_PASSCODE_HASH",
];

const UNAUTH_API_ROUTES: Array<{ method: "GET" | "POST"; path: string; data?: unknown }> = [
  { method: "POST", path: "/api/ai/estimate", data: { text: "2 eggs" } },
  {
    method: "POST",
    path: "/api/ai/correct",
    data: { entryId: "00000000-0000-0000-0000-000000000000", correctionText: "half" },
  },
  { method: "POST", path: "/api/ai/photo", data: {} },
  { method: "POST", path: "/api/ai/transcribe", data: {} },
  { method: "POST", path: "/api/barcode/lookup", data: { barcode: "9300605123456" } },
  { method: "GET", path: "/api/export?format=json" },
];

function fetchSetCookie(res: APIResponse): string {
  const values = res.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie");
  return values.map((h) => h.value).join("\n");
}

function expectNoSecretLeak(text: string, label: string) {
  for (const name of SECRET_NAMES) {
    expect(text, `${label} must not contain server-only env name ${name}`).not.toContain(name);
  }
  expect(text, `${label} must not leak passcodeHash`).not.toContain("passcodeHash");
  expect(text, `${label} must not leak a stack trace`).not.toMatch(/\n\s+at\s+\S+/);
}

async function expectUnauthorized(
  request: APIRequestContext,
  route: { method: "GET" | "POST"; path: string; data?: unknown },
  cookieHeader: string | null,
  label: string,
) {
  const res = await request.fetch(route.path, {
    method: route.method,
    data: route.data,
    headers: cookieHeader ? { Cookie: cookieHeader } : {},
    maxRedirects: 0,
  });
  expect(res.status(), `${route.method} ${route.path} (${label}) must return 401`).toBe(401);
  const body = (await res.json()) as { code?: unknown; error?: unknown };
  expect(body.code, `${route.method} ${route.path} (${label}) must return UNAUTHORIZED`).toBe(
    "UNAUTHORIZED",
  );
  expectNoSecretLeak(JSON.stringify(body), `${route.method} ${route.path} (${label}) response`);
}

async function signIn(page: Page, passcode = "changeme") {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill(passcode);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
}

async function expandSettings(page: Page) {
  const btn = page.locator("button[aria-expanded]").filter({ hasText: /^Settings$/i }).first();
  if ((await btn.count()) === 0) return;
  if ((await btn.getAttribute("aria-expanded")) === "false") {
    await btn.click();
    await expect(btn).toHaveAttribute("aria-expanded", "true");
  }
}

async function sessionToken(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  const session = cookies.find((c) => c.name === "session");
  expect(session, "sign-in must set a session cookie").toBeTruthy();
  return session!.value;
}

test("AC-2/P5-AC-3/P5-AC-4/P5-T2/P5-T3: /sw.js, manifest, icons and auth routes are public while / and every API route reject unauthenticated, bogus, and revoked sessions", async ({
  request,
}) => {
  // /sw.js must be served publicly at 200 (not redirected to /login).
  const swRes = await request.get("/sw.js", { maxRedirects: 0 });
  expect(swRes.status(), "/sw.js must be publicly served with 200 (P5-T2)").toBe(200);
  expect(swRes.headers()["content-type"] ?? "").toMatch(/javascript/i);
  const swBody = await swRes.text();
  expect(swBody).toMatch(/addEventListener\(\s*["']fetch["']/);
  expect(swBody).not.toMatch(/\bcaches\b/);
  expectNoSecretLeak(swBody, "/sw.js");

  const manifestRes = await request.get("/manifest.webmanifest", { maxRedirects: 0 });
  expect(manifestRes.status()).toBe(200);
  const manifest = (await manifestRes.json()) as {
    display?: string;
    start_url?: string;
    icons?: Array<{ sizes?: string; src?: string }>;
    theme_color?: string;
    background_color?: string;
  };
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toBe("/");
  expect(manifest.icons?.some((icon) => icon.sizes === "192x192")).toBe(true);
  expect(manifest.icons?.some((icon) => icon.sizes === "512x512")).toBe(true);
  expect(manifest.theme_color).toBeTruthy();
  expect(manifest.background_color).toBeTruthy();

  for (const iconPath of ["/icon-192.png", "/icon-512.png"]) {
    const iconRes = await request.get(iconPath, { maxRedirects: 0 });
    expect(iconRes.status(), `${iconPath} must be public 200`).toBe(200);
    expect(iconRes.headers()["content-type"] ?? "").toMatch(/image\/png/i);
    expect((await iconRes.body()).length).toBeGreaterThan(100);
  }

  // /login is public; no secrets in HTML.
  const loginRes = await request.get("/login", { maxRedirects: 0 });
  expect(loginRes.status()).toBe(200);
  expectNoSecretLeak(await loginRes.text(), "/login HTML");

  // `/` redirects to /login for missing and bogus cookies.
  for (const cookie of [null, "session=bogus-phase5-cookie"]) {
    const rootRes = await request.get("/", {
      maxRedirects: 0,
      headers: cookie ? { Cookie: cookie } : {},
    });
    expect([302, 303, 307, 308], `/ (${cookie ?? "no cookie"}) must redirect`).toContain(
      rootRes.status(),
    );
    expect(rootRes.headers()["location"] ?? "").toMatch(/\/login(?:\?.*)?$/);
  }

  // /api/auth/login rejects missing/wrong passcode without leaking.
  for (const data of [{}, { passcode: "wrong-phase5-passcode" }]) {
    const badLogin = await request.post("/api/auth/login", { data });
    expect(badLogin.status(), "/api/auth/login must reject invalid passcode with 401").toBe(401);
    const setCookie = fetchSetCookie(badLogin);
    expect(setCookie).not.toMatch(/session=/);
    expectNoSecretLeak(await badLogin.text(), "/api/auth/login error");
  }
  const unauthLogout = await request.post("/api/auth/logout");
  expect(unauthLogout.status()).toBe(200);

  // Valid login sets hardened cookie flags (dev: not Secure) and works.
  const login = await request.post("/api/auth/login", { data: { passcode: "changeme" } });
  expect(login.status()).toBe(200);
  const setCookie = fetchSetCookie(login);
  expect(setCookie).toMatch(/session=[^;]+/);
  expect(setCookie).toMatch(/HttpOnly/i);
  expect(setCookie).toMatch(/SameSite=Lax/i);
  expect(setCookie).toMatch(/Path=\//i);
  expect(setCookie).toMatch(/Max-Age=15552000/);
  const token = setCookie.match(/session=([^;]+)/)?.[1];
  expect(token, "login must return a session token cookie").toBeTruthy();
  const cookieHeader = `session=${token}`;

  const authedExport = await request.get("/api/export?format=json", {
    headers: { Cookie: cookieHeader },
  });
  expect(authedExport.status(), "valid session must be accepted by /api/export").toBe(200);

  // Logout revokes the server-side session token.
  const logout = await request.post("/api/auth/logout", {
    headers: { Cookie: cookieHeader },
  });
  expect(logout.status()).toBe(200);

  // Revoked cookie redirects `/` to /login.
  const revokedRoot = await request.get("/", {
    maxRedirects: 0,
    headers: { Cookie: cookieHeader },
  });
  expect([302, 303, 307, 308]).toContain(revokedRoot.status());
  expect(revokedRoot.headers()["location"] ?? "").toMatch(/\/login(?:\?.*)?$/);

  // Every API route rejects missing, bogus, and revoked cookies with 401 UNAUTHORIZED.
  const cookieVariants: Array<[string, string | null]> = [
    ["missing cookie", null],
    ["bogus cookie", "session=bogus-phase5-token"],
    ["revoked cookie", cookieHeader],
  ];
  for (const [label, cookie] of cookieVariants) {
    for (const route of UNAUTH_API_ROUTES) {
      await expectUnauthorized(request, route, cookie, label);
    }
  }
});

test("AC-1/AC-2/P5-AC-3/P5-AC-4/P5-AC-5/P5-T2/P5-T3: PWA assets are reachable, home avoids secret leaks, and passcode change revokes every session", async ({
  page,
  request,
}) => {
  const swRes = await request.get("/sw.js", { maxRedirects: 0 });
  expect(swRes.status(), "/sw.js must be publicly served with 200 (P5-T2)").toBe(200);
  const swBody = await swRes.text();
  expect(swBody).toMatch(/skipWaiting\s*\(/);
  expect(swBody).toMatch(/clients\.claim\s*\(/);
  expect(swBody).not.toMatch(/\bcaches\b/);

  await signIn(page);
  const html = await page.content();
  expectNoSecretLeak(html, "home page HTML");

  const oldToken = await sessionToken(page);
  const oldCookie = `session=${oldToken}`;

  // Change passcode through Settings -> all sessions revoked server-side.
  await expandSettings(page);
  await page.getByPlaceholder("Current passcode").fill("changeme");
  await page.getByPlaceholder("New passcode (6+ characters)").fill("phase5-passcode");
  await page.getByRole("button", { name: "Change passcode" }).click();
  await expect(page).toHaveURL(/\/login$/);

  const oldTokenRes = await request.get("/api/export?format=json", {
    headers: { Cookie: oldCookie },
  });
  expect(
    oldTokenRes.status(),
    "changing the passcode must revoke every existing session (AC-2 / P5-AC-5)",
  ).toBe(401);

  // Old passcode rejected; new passcode works.
  const oldPasscodeLogin = await request.post("/api/auth/login", {
    data: { passcode: "changeme" },
  });
  expect(oldPasscodeLogin.status(), "old passcode must stop working after reset").toBe(401);

  await signIn(page, "phase5-passcode");
  const newToken = await sessionToken(page);
  const newTokenRes = await request.get("/api/export?format=json", {
    headers: { Cookie: `session=${newToken}` },
  });
  expect(newTokenRes.status(), "new passcode sign-in must create a valid session").toBe(200);

  // Restore dev fallback passcode for any later tests/re-runs on the same server.
  await expandSettings(page);
  await page.getByPlaceholder("Current passcode").fill("phase5-passcode");
  await page.getByPlaceholder("New passcode (6+ characters)").fill("changeme");
  await page.getByRole("button", { name: "Change passcode" }).click();
  await expect(page).toHaveURL(/\/login$/);
  const revokedNewRes = await request.get("/api/export?format=json", {
    headers: { Cookie: `session=${newToken}` },
  });
  expect(revokedNewRes.status(), "second passcode change must revoke the new session too").toBe(401);
  await signIn(page, "changeme");
});
