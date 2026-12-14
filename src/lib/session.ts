// Session expiry and token hashing helpers (AC-2, Q-020).
// Millisecond-based so tests can pass explicit clocks.

import { createHash } from "node:crypto";

export const SESSION_TTL_MS = 180 * 24 * 60 * 60 * 1000;

export function sessionExpiryMs(nowMs: number): number {
  return nowMs + SESSION_TTL_MS;
}

export function isSessionExpired(expiresAtMs: number, nowMs: number): boolean {
  return nowMs >= expiresAtMs;
}

// Only this hash is ever stored server-side; the raw token exists solely
// in the HttpOnly cookie.
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
