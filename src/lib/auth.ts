// Passcode hashing/verification and server-side sessions (AC-2, Q-020).
// Server-only: uses node:crypto scrypt. The passcode itself is never stored;
// only a salted hash (APP_PASSCODE_HASH early, settings override later).

import {
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { getSettings, getStore } from "./store";
import {
  hashToken,
  isSessionExpired,
  SESSION_TTL_MS,
  sessionExpiryMs,
} from "./session";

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

function configuredPasscodeHash(): string | null {
  return getSettings().passcodeHash ?? process.env.APP_PASSCODE_HASH ?? null;
}

export function checkPasscode(passcode: string): boolean {
  const stored = configuredPasscodeHash();
  if (stored) return verifyPasscode(passcode, stored);
  // Development fallback only (no hash configured): documented in README.
  // Production deployments must set APP_PASSCODE_HASH.
  if (process.env.NODE_ENV !== "production") {
    return passcode === (process.env.DEV_PASSCODE ?? DEV_FALLBACK_PASSCODE);
  }
  return false;
}

export function createSession(): { token: string; expiresAt: number } {
  const token = randomUUID() + "." + randomBytes(24).toString("hex");
  const now = Date.now();
  const expiresAt = sessionExpiryMs(now);
  getStore().sessions.set(hashToken(token), {
    tokenHash: hashToken(token),
    createdAt: now,
    lastUsedAt: now,
    expiresAt,
  });
  return { token, expiresAt };
}

export function validateSession(token: string | undefined): boolean {
  if (!token) return false;
  const store = getStore();
  const record = store.sessions.get(hashToken(token));
  if (!record) return false;
  const now = Date.now();
  if (isSessionExpired(record.expiresAt, now)) {
    store.sessions.delete(record.tokenHash);
    return false;
  }
  // Renewable on use (AC-2).
  record.lastUsedAt = now;
  record.expiresAt = sessionExpiryMs(now);
  return true;
}

export function revokeSession(token: string | undefined): void {
  if (!token) return;
  getStore().sessions.delete(hashToken(token));
}

export function revokeAllSessions(): void {
  getStore().sessions.clear();
}
