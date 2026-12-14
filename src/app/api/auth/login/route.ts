import { NextResponse } from "next/server";
import { checkPasscode, createSession, SESSION_COOKIE } from "@/lib/auth";
import { SESSION_TTL_MS } from "@/lib/session";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    passcode?: unknown;
  } | null;
  const passcode = typeof body?.passcode === "string" ? body.passcode : "";
  if (!passcode || !checkPasscode(passcode)) {
    return NextResponse.json({ error: "invalid passcode" }, { status: 401 });
  }
  const { token } = createSession();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
  return res;
}
