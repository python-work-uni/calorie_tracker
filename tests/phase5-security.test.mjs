import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule } from "./helpers.mjs";

// Phase 5 / P5-T3 (AC-2, AC-3, AC-35).
// Covers P5-AC-4 (route-family unauthenticated matrix + Server Action guard),
// P5-AC-5 (session drills: TTL, rolling renewal, expiry/cleanup, revocation,
// cookie flags, hashed-only storage), and P5-AC-6 (repeatable secrets audit +
// no NEXT_PUBLIC_ secret exposure / secret logging / client prop leaks).
// Contracts assumed: see TASKS.md "Contracts and assumptions adopted at
// /acceptance (Phase 5)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

const SECRET_NAMES = [
  "OPENCODE_GO_API_KEY",
  "OPENROUTER_API_KEY",
  "TAVILY_API_KEY",
  "FIRECRAWL_API_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "APP_PASSCODE_HASH",
];

const AUTH_EXPORTS = [
  "sessionCookieOptions",
  "hashPasscode",
  "verifyPasscode",
  "checkPasscode",
  "createSession",
  "validateSession",
  "revokeSession",
  "revokeAllSessions",
  "cleanupExpiredSessions",
];

const SESSION_STORE_EXPORTS = [
  "saveSessionRecord",
  "getSessionRecord",
  "updateSessionRecord",
  "deleteSessionRecord",
  "deleteAllSessionRecords",
  "cleanupExpiredSessionRecords",
];

function stripTsComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function withMemoryEnv(fn) {
  return async () => {
    const saved = {
      SUPABASE_URL: process.env.SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    };
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      await fn();
    } finally {
      if (saved.SUPABASE_URL === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = saved.SUPABASE_URL;
      if (saved.SUPABASE_SERVICE_ROLE_KEY === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = saved.SUPABASE_SERVICE_ROLE_KEY;
    }
  };
}

test("P5-AC-4/AC-2/P5-T3: every Server Action guards before store access, route families validate sessions, and proxy treats /sw.js + public assets as public", () => {
  const actionsSrc = stripTsComments(readRel("src/app/actions.ts"));
  const exportMatches = [...actionsSrc.matchAll(/export\s+async\s+function\s+(\w+)\b/g)];
  const actionNames = exportMatches.map((match) => match[1]);
  assert.ok(actionNames.length >= 25, "actions.ts must export the Phase 1-4 Server Actions");
  assert.ok(actionNames.includes("logout"), "actions.ts must export logout");
  assert.ok(actionNames.includes("changePasscode"), "actions.ts must export changePasscode");

  const storeCallRe =
    /\b(getSettings|updateSettings|createEntry|createEntriesSubmission|updateEntry|getEntryById|listEntries|listAllEntries|listSnapshots|listFavoriteMeals|listPantryItems|listWeightCheckIns|savePantryItem|saveFavoriteMeal|saveWeightCheckIn|deleteFavoriteMeal|deletePantryItem|deleteWeightCheckIn|setGoalForDate|applyManualOverride|resolveStoredTarget|write|delete)\s*\(/;

  for (let i = 0; i < exportMatches.length; i += 1) {
    const name = exportMatches[i][1];
    const start = exportMatches[i].index;
    const end = i + 1 < exportMatches.length ? exportMatches[i + 1].index : actionsSrc.length;
    const body = actionsSrc.slice(start, end);
    if (name === "logout") {
      assert.match(
        body,
        /await\s+revokeSession\s*\(/,
        "logout Server Action must await revokeSession() (P5-AC-5)",
      );
      continue;
    }
    const requireIdx = body.search(/await\s+requireSession\s*\(\s*\)/);
    assert.ok(requireIdx >= 0, `${name} must call await requireSession() (AC-2 / P5-T3)`);
    const beforeGuard = body.slice(0, requireIdx);
    assert.ok(
      !storeCallRe.test(beforeGuard),
      `${name} must reject unauthenticated calls before any store access (P5-T3)`,
    );
  }

  const changePasscodeBody = actionsSrc.slice(
    actionsSrc.indexOf("export async function changePasscode"),
    actionsSrc.indexOf("export async function logout"),
  );
  assert.match(
    changePasscodeBody,
    /await\s+revokeAllSessions\s*\(/,
    "changePasscode must await revokeAllSessions() so every session is revoked (P5-T3/AC-2)",
  );

  // API route families validate sessions asynchronously and before work.
  const apiRoutes = [
    "src/app/api/ai/estimate/route.ts",
    "src/app/api/ai/correct/route.ts",
    "src/app/api/ai/photo/route.ts",
    "src/app/api/ai/transcribe/route.ts",
    "src/app/api/barcode/lookup/route.ts",
    "src/app/api/export/route.ts",
  ];
  for (const rel of apiRoutes) {
    const src = stripTsComments(readRel(rel));
    assert.match(src, /await\s+validateSession\s*\(/, `${rel} must await validateSession() (P5-T1/P5-T3)`);
    assert.match(src, /401/, `${rel} must return HTTP 401 when unauthenticated`);
    assert.match(src, /UNAUTHORIZED/, `${rel} must return code UNAUTHORIZED when unauthenticated`);
  }

  // Pages gate on session validation (redirect to /login when invalid).
  for (const rel of ["src/app/page.tsx", "src/app/login/page.tsx"]) {
    const src = stripTsComments(readRel(rel));
    assert.match(src, /await\s+validateSession\s*\(/, `${rel} must await validateSession()`);
  }
  assert.match(readRel("src/app/page.tsx"), /redirect\(\s*["']\/login["']\s*\)/);

  // Auth routes: login rejects bad passcode 401, logout revokes + clears cookie.
  const loginRoute = readRel("src/app/api/auth/login/route.ts");
  assert.match(loginRoute, /status:\s*401/, "/api/auth/login must reject wrong/missing passcode with 401");
  assert.match(loginRoute, /await\s+checkPasscode\s*\(/, "/api/auth/login must await async checkPasscode()");
  assert.match(loginRoute, /await\s+createSession\s*\(/, "/api/auth/login must await async createSession()");
  assert.match(loginRoute, /sessionCookieOptions\s*\(/, "/api/auth/login must set cookie with sessionCookieOptions()");
  const logoutRoute = readRel("src/app/api/auth/logout/route.ts");
  assert.match(logoutRoute, /await\s+revokeSession\s*\(/, "/api/auth/logout must await revokeSession()");

  // Public assets through the proxy (incl. new /sw.js).
  const proxy = readRel("src/proxy.ts");
  for (const asset of ["/login", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/sw.js"]) {
    assert.ok(
      proxy.includes(`"${asset}"`) || proxy.includes(`'${asset}'`),
      `src/proxy.ts must treat ${asset} as a public path (P5-T3/P5-AC-4)`,
    );
  }
  assert.ok(proxy.includes("/api/auth/"), "src/proxy.ts must keep /api/auth/* public");
});

test(
  "P5-AC-5/AC-2/P5-T3: session drills cover 180-day TTL, hashed-only storage, rolling renewal, expiry rejection/cleanup, cookie flags, and passcode hashing",
  withMemoryEnv(async () => {
    const authSrc = readRel("src/lib/auth.ts");
    assert.match(
      authSrc,
      /from\s+["']\.\/store\.ts["']/,
      "src/lib/auth.ts must use explicit ./store.ts import so node --test loads it directly (P5-T3 contract)",
    );
    assert.match(
      authSrc,
      /from\s+["']\.\/session\.ts["']/,
      "src/lib/auth.ts must use explicit ./session.ts import so node --test loads it directly (P5-T3 contract)",
    );

    const auth = await loadModule("../src/lib/auth.ts", AUTH_EXPORTS);
    const store = await loadModule("../src/lib/store.ts", SESSION_STORE_EXPORTS);
    const session = await loadModule("../src/lib/session.ts", ["hashToken"]);

    const DAY_MS = 24 * 60 * 60 * 1000;
    assert.equal(
      typeof session.SESSION_TTL_MS,
      "number",
      "src/lib/session.ts must export SESSION_TTL_MS",
    );
    assert.equal(session.SESSION_TTL_MS, 180 * DAY_MS, "session TTL must be exactly 180 days (AC-2)");
    assert.equal(session.SESSION_TTL_MS, 15_552_000_000);

    // Cookie flags: HttpOnly, SameSite=Lax, Path=/, Max-Age=15552000; Secure only in production.
    const devOpts = auth.sessionCookieOptions();
    assert.equal(devOpts.httpOnly, true, "session cookie must be HttpOnly");
    assert.equal(devOpts.sameSite, "lax", "session cookie must be SameSite=Lax");
    assert.equal(devOpts.path, "/", "session cookie Path must be /");
    assert.equal(devOpts.maxAge, 15_552_000, "session cookie Max-Age must be 15552000 (180 days)");
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const prodOpts = auth.sessionCookieOptions();
      assert.equal(prodOpts.secure, true, "session cookie must be Secure when NODE_ENV=production");
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }

    // Passcode hashing never stores/includes plaintext.
    const passHash = auth.hashPasscode("phase5-correct-horse");
    assert.match(passHash, /^scrypt:[0-9a-f]+:[0-9a-f]+$/, "passcode hash must be salted scrypt format");
    assert.ok(!passHash.includes("phase5-correct-horse"), "passcode hash must never contain plaintext");
    assert.equal(auth.verifyPasscode("phase5-correct-horse", passHash), true);
    assert.equal(auth.verifyPasscode("wrong-passcode", passHash), false);

    const realNow = Date.now;
    let now = 1_800_000_000_000;
    Date.now = () => now;
    try {
      await auth.revokeAllSessions();

      const created = await auth.createSession();
      assert.ok(created && typeof created.token === "string" && created.token.length >= 16);
      assert.equal(created.expiresAt, now + session.SESSION_TTL_MS, "createSession expiresAt = now + 180 days");

      const tokenHash = session.hashToken(created.token);
      const record = await store.getSessionRecord(tokenHash);
      assert.ok(record, "createSession must store the session keyed by sha256(token)");
      assert.equal(record.tokenHash, tokenHash, "stored record carries tokenHash");
      assert.equal(record.createdAt, now);
      assert.equal(record.lastUsedAt, now);
      assert.equal(record.expiresAt, now + session.SESSION_TTL_MS);
      assert.ok(
        !JSON.stringify(record).includes(created.token),
        "raw session token must never be stored server-side (hashed-only, AC-2)",
      );
      assert.equal(
        await store.getSessionRecord(created.token),
        null,
        "raw token must not be a valid lookup key in server storage",
      );

      assert.equal(await auth.validateSession(undefined), false, "missing token must be rejected");
      assert.equal(await auth.validateSession("bogus-phase5-token"), false, "bogus token must be rejected");

      // Rolling renewal on each valid use.
      now += 5 * 60 * 1000;
      assert.equal(await auth.validateSession(created.token), true);
      const renewed = await store.getSessionRecord(tokenHash);
      assert.equal(renewed.lastUsedAt, now, "validateSession must roll lastUsedAt on use");
      assert.equal(
        renewed.expiresAt,
        now + session.SESSION_TTL_MS,
        "validateSession must roll expiresAt forward by the full 180-day TTL (AC-2)",
      );

      // Expired token is rejected and its row deleted (expired-row cleanup on validation).
      now = renewed.expiresAt;
      assert.equal(await auth.validateSession(created.token), false, "expired token must be rejected");
      assert.equal(
        await store.getSessionRecord(tokenHash),
        null,
        "expired session row must be deleted when validation rejects it",
      );

      // Explicit expired-row cleanup.
      now = 1_800_000_000_000;
      await store.saveSessionRecord({
        tokenHash: "expired-row-phase5",
        createdAt: now - 200 * DAY_MS,
        lastUsedAt: now - 200 * DAY_MS,
        expiresAt: now - 1000,
      });
      await store.saveSessionRecord({
        tokenHash: "live-row-phase5",
        createdAt: now,
        lastUsedAt: now,
        expiresAt: now + DAY_MS,
      });
      const removed = await auth.cleanupExpiredSessions(now);
      assert.equal(removed, 1, "cleanupExpiredSessions(now) must delete and return the count of expired rows");
      assert.equal(await store.getSessionRecord("expired-row-phase5"), null);
      assert.ok(await store.getSessionRecord("live-row-phase5"), "cleanup must keep unexpired sessions");
      await store.deleteAllSessionRecords();
    } finally {
      Date.now = realNow;
      await auth.revokeAllSessions();
    }
  }),
);

test(
  "P5-AC-5/AC-2/P5-T3: revokeSession invalidates one session, revokeAllSessions invalidates all, and logout/passcode-change paths revoke server-side",
  withMemoryEnv(async () => {
    const auth = await loadModule("../src/lib/auth.ts", AUTH_EXPORTS);
    const store = await loadModule("../src/lib/store.ts", SESSION_STORE_EXPORTS);
    const session = await loadModule("../src/lib/session.ts", ["hashToken"]);

    await auth.revokeAllSessions();
    try {
      const first = await auth.createSession();
      const second = await auth.createSession();
      assert.equal(await auth.validateSession(first.token), true);
      assert.equal(await auth.validateSession(second.token), true);

      await auth.revokeSession(first.token);
      assert.equal(await auth.validateSession(first.token), false, "revokeSession must invalidate the given token");
      assert.equal(
        await store.getSessionRecord(session.hashToken(first.token)),
        null,
        "revokeSession must delete the hashed session row",
      );
      assert.equal(await auth.validateSession(second.token), true, "revoking one session must keep others valid");

      await auth.revokeAllSessions();
      assert.equal(await auth.validateSession(second.token), false, "revokeAllSessions must invalidate every session");
      assert.equal(await store.getSessionRecord(session.hashToken(second.token)), null);
    } finally {
      await auth.revokeAllSessions();
    }

    const actions = readRel("src/app/actions.ts");
    const logoutRoute = readRel("src/app/api/auth/logout/route.ts");
    assert.match(actions, /await\s+revokeSession\s*\(/, "logout action must await revokeSession()");
    assert.match(actions, /await\s+revokeAllSessions\s*\(/, "changePasscode action must await revokeAllSessions()");
    assert.match(logoutRoute, /await\s+revokeSession\s*\(/, "/api/auth/logout must await revokeSession()");
  }),
);

function writeFileAt(dir, rel, content) {
  const full = path.join(dir, rel);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function walkFiles(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, base));
    else out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out;
}

test("P5-AC-6/AC-3/AC-35/P5-T3: npm run audit:secrets detects key names/values, .next/static, NEXT_PUBLIC_ leaks and committed env files, while .env* ignore rules stay intact and no secrets leak in src", () => {
  const pkg = JSON.parse(readRel("package.json"));
  assert.equal(
    pkg.scripts?.["audit:secrets"],
    "node scripts/audit-secrets.mjs",
    'package.json must wire "audit:secrets" to scripts/audit-secrets.mjs (P5-T3)',
  );
  const scriptRel = "scripts/audit-secrets.mjs";
  const scriptPath = path.join(root, scriptRel);
  assert.ok(existsSync(scriptPath), "scripts/audit-secrets.mjs must exist (P5-T3)");
  const scriptSrc = readFileSync(scriptPath, "utf8");
  for (const keyName of SECRET_NAMES) {
    assert.ok(scriptSrc.includes(keyName), `audit script must check server-only key name ${keyName} (AC-3)`);
  }
  assert.match(scriptSrc, /NEXT_PUBLIC_/, "audit script must check NEXT_PUBLIC_ secret exposure");
  assert.match(scriptSrc, /\.next\/static/, "audit script must scan .next/static build output");
  assert.match(scriptSrc, /--root/, "audit script must support --root <dir> for fixture tests");
  assert.match(scriptSrc, /git\s+ls-files|ls-files/, "audit script must cover tracked repo files");

  // .env* ignore rules: .env.local/.env.production ignored, .env.example tracked.
  for (const envFile of [".env", ".env.local", ".env.production"]) {
    const ignored = spawnSync("git", ["-C", root, "check-ignore", "-q", envFile]);
    assert.equal(ignored.status, 0, `${envFile} must be gitignored (never commit env values)`);
  }
  const exampleIgnored = spawnSync("git", ["-C", root, "check-ignore", "-q", ".env.example"]);
  assert.notEqual(exampleIgnored.status, 0, ".env.example must remain tracked (names only)");

  // Fixture audit runs: clean root passes; planted leaks fail naming the file.
  const tempRoots = [];
  const makeRoot = () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "phase5-audit-"));
    tempRoots.push(dir);
    return dir;
  };
  const runAudit = (dir) =>
    spawnSync(process.execPath, [scriptPath, "--root", dir], { encoding: "utf8", timeout: 30_000 });

  try {
    const clean = makeRoot();
    writeFileAt(clean, "src/safe.ts", "export const value = 1;\n");
    writeFileAt(
      clean,
      ".env.example",
      `${SECRET_NAMES.map((name) => `${name}=`).join("\n")}\n# never use NEXT_PUBLIC_ for server keys\n`,
    );
    const cleanRes = runAudit(clean);
    assert.equal(
      cleanRes.status,
      0,
      `audit:secrets must exit 0 on a clean fixture root (stderr: ${cleanRes.stderr || cleanRes.stdout})`,
    );

    const staticLeak = makeRoot();
    writeFileAt(staticLeak, "src/safe.ts", "export const value = 1;\n");
    writeFileAt(
      staticLeak,
      ".next/static/chunks/leak.js",
      'const keyName = "OPENCODE_GO_API_KEY";\n',
    );
    const staticRes = runAudit(staticLeak);
    assert.notEqual(
      staticRes.status,
      0,
      "audit:secrets must fail when a server-only key name appears in .next/static/ (AC-3)",
    );
    assert.match(
      `${staticRes.stdout}\n${staticRes.stderr}`,
      /\.next\/static\/chunks\/leak\.js/,
      "audit failure output must name the offending .next/static file",
    );

    const publicLeak = makeRoot();
    writeFileAt(
      publicLeak,
      "src/leak.ts",
      'export const leaked = process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY;\n',
    );
    const publicRes = runAudit(publicLeak);
    assert.notEqual(publicRes.status, 0, "audit:secrets must fail on NEXT_PUBLIC_ secret exposure (AC-3)");
    assert.match(
      `${publicRes.stdout}\n${publicRes.stderr}`,
      /src\/leak\.ts/,
      "audit failure output must name the file with NEXT_PUBLIC_ secret exposure",
    );

    const valueLeak = makeRoot();
    writeFileAt(
      valueLeak,
      "src/config.ts",
      'export const apiKey = "sk-phase5-1234567890abcdefghijklmnop";\n',
    );
    const valueRes = runAudit(valueLeak);
    assert.notEqual(valueRes.status, 0, "audit:secrets must fail on a committed secret-shaped value");

    const envLeak = makeRoot();
    writeFileAt(envLeak, ".env.local", "SUPABASE_SERVICE_ROLE_KEY=super-secret-value\n");
    const envRes = runAudit(envLeak);
    assert.notEqual(envRes.status, 0, "audit:secrets must fail when a real .env.local is present/committed");
  } finally {
    for (const dir of tempRoots) rmSync(dir, { recursive: true, force: true });
  }

  // Real repo tree must pass the audit cleanly.
  const repoRes = runAudit(root);
  assert.equal(
    repoRes.status,
    0,
    `npm run audit:secrets (scripts/audit-secrets.mjs) must pass on the clean repo tree: ${repoRes.stdout}\n${repoRes.stderr}`,
  );

  // Static client secrecy checks.
  const srcFiles = walkFiles(path.join(root, "src")).filter((rel) => rel.endsWith(".ts") || rel.endsWith(".tsx"));
  for (const rel of srcFiles) {
    const src = readFileSync(path.join(root, "src", rel), "utf8");
    assert.ok(
      !/\bNEXT_PUBLIC_/.test(src),
      `src/${rel} must not use NEXT_PUBLIC_ (all secrets are server-only, AC-3)`,
    );
    for (const line of src.split(/\r?\n/)) {
      if (!/\bconsole\.(log|error|warn|info|debug)\s*\(/.test(line)) continue;
      assert.ok(
        !SECRET_NAMES.some((name) => line.includes(name)) && !line.includes("passcodeHash"),
        `src/${rel} must never log secret names/values or passcodeHash: ${line.trim()}`,
      );
    }
  }
  const dashboard = readRel("src/app/Dashboard.tsx");
  const loginForm = readRel("src/app/login/LoginForm.tsx");
  for (const client of [dashboard, loginForm]) {
    assert.ok(!client.includes("passcodeHash"), "client components must never receive passcodeHash (AC-2/AC-3)");
    assert.ok(
      !SECRET_NAMES.some((name) => client.includes(name)),
      "client components must never reference server-only secret env names (AC-3)",
    );
  }
  const envExample = readRel(".env.example");
  for (const name of SECRET_NAMES) {
    assert.match(
      envExample,
      new RegExp(`^${name}=\\s*$`, "m"),
      `.env.example must list ${name} with an empty value only (names only, AC-3)`,
    );
  }
  assert.ok(
    !new RegExp(`NEXT_PUBLIC_(?:${SECRET_NAMES.join("|")})`).test(`${envExample}\n${srcFiles.map((rel) => readRel(path.posix.join("src", rel))).join("\n")}`),
    "no NEXT_PUBLIC_ prefixed server secret names may appear in .env.example or src/",
  );
});
