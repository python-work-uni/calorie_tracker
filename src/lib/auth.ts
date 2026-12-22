// Passcode hashing/verification and server-side sessions (AC-2, Q-020).
// Server-only: uses node:crypto scrypt. The passcode itself is never stored;
// only a salted hash (APP_PASSCODE_HASH early, settings override later).
// Phase 5: every session read/write goes through the async store API.

import {
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import {
  cleanupExpiredSessionRecords,
  deleteAllSessionRecords,
  deleteSessionRecord,
  getSessionRecord,
  getSettings,
  saveSessionRecord,
  updateSessionRecord,
} from "./store.ts";
import {
  hashToken,
  isSessionExpired,
  SESSION_TTL_MS,
  sessionExpiryMs,
} from "./session.ts";

export const SESSION_COOKIE = "session";

// Single source of truth for the session-cookie flags (AC-2). Login sets
// the cookie with these options, and every validated use re-issues it (see
// requireSession in app/actions.ts) so the browser's 180-day Max-Age
// renews on use along with the server-side expiry extended by
// validateSession below.
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}

const DEV_FALLBACK_PASSCODE = "changeme";

export function hashPasscode(passcode: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(passcode, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPasscode(passcode: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  const actual = scryptSync(passcode, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function configuredPasscodeHash(): Promise<string | null> {
  const settings = await getSettings();
  return settings.passcodeHash ?? process.env.APP_PASSCODE_HASH ?? null;
}

export async function checkPasscode(passcode: string): Promise<boolean> {
  const stored = await configuredPasscodeHash();
  if (stored) return verifyPasscode(passcode, stored);
  // Development fallback only (no hash configured): documented in README.
  // Production deployments must set APP_PASSCODE_HASH.
  if (process.env.NODE_ENV !== "production") {
    return passcode === (process.env.DEV_PASSCODE ?? DEV_FALLBACK_PASSCODE);
  }
  return false;
}

export async function createSession(): Promise<{ token: string; expiresAt: number }> {
  const token = randomUUID() + "." + randomBytes(24).toString("hex");
  const now = Date.now();
  const expiresAt = sessionExpiryMs(now);
  const tokenHash = hashToken(token);
  await saveSessionRecord({
    tokenHash,
    createdAt: now,
    lastUsedAt: now,
    expiresAt,
  });
  return { token, expiresAt };
}

export async function validateSession(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const tokenHash = hashToken(token);
  const record = await getSessionRecord(tokenHash);
  if (!record) return false;
  const now = Date.now();
  if (isSessionExpired(record.expiresAt, now)) {
    await deleteSessionRecord(record.tokenHash);
    return false;
  }
  // Renewable on use (AC-2).
  await updateSessionRecord(record.tokenHash, {
    lastUsedAt: now,
    expiresAt: sessionExpiryMs(now),
  });
  return true;
}

export async function revokeSession(token: string | undefined): Promise<void> {
  if (!token) return;
  await deleteSessionRecord(hashToken(token));
}

export async function revokeAllSessions(): Promise<void> {
  await deleteAllSessionRecords();
}

export async function cleanupExpiredSessions(nowMs: number = Date.now()): Promise<number> {
  return await cleanupExpiredSessionRecords(nowMs);
}
