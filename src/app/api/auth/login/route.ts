import { NextResponse } from "next/server";
import {
  checkPasscode,
  createSession,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    passcode?: unknown;
  } | null;
  const passcode = typeof body?.passcode === "string" ? body.passcode : "";
  if (!passcode || !(await checkPasscode(passcode))) {
    return NextResponse.json({ error: "invalid passcode" }, { status: 401 });
  }
  const { token } = await createSession();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}
