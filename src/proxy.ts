import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE } from "./lib/auth";

// Optimistic gate only (presence of cookie). Real session validation
// happens server-side in pages/actions via validateSession (Q-020).
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE)?.value);

  const isPublic =
    pathname === "/login" ||
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/fonts/") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/icon-192.png" ||
    pathname === "/icon-512.png" ||
    pathname === "/sw.js" ||
    pathname === "/favicon.ico";

  if (isPublic || hasSessionCookie) {
    // Do not redirect /login -> / based solely on cookie presence: a revoked
    // or stale cookie would bounce between / (validateSession -> /login) and
    // /login (proxy -> /) in an infinite 307 loop (AC-2). /login validates the
    // session server-side before redirecting to /.
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "Please sign in to continue.", code: "UNAUTHORIZED" },
      { status: 401 },
    );
  }
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
