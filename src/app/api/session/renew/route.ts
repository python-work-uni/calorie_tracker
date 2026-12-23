import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions, validateSession } from "@/lib/auth";

// Lightweight cookie-renewal route used by the server-rendered dashboard.
// Server Components cannot set cookies; this route keeps the 180-day rolling
// browser cookie fresh on app open without duplicating the dashboard data
// fetch as a Server Action (AC-2 / P7-AC-1).
export async function POST() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token || !(await validateSession(token))) {
    return NextResponse.json(
      { ok: false, error: "Please sign in to continue.", code: "UNAUTHORIZED" },
      { status: 401 },
    );
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return response;
}
