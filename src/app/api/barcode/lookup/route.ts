import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions, validateSession } from "@/lib/auth";
import { lookupBarcode, normalizeBarcode } from "@/lib/barcode/lookup";
import { hashToken } from "@/lib/session";

export const maxDuration = 60;

function errorResponse(token: string, status: number, body: unknown) {
  const res = NextResponse.json(body, { status });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token || !(await validateSession(token))) {
    return NextResponse.json(
      { error: "Please sign in to look up barcodes.", code: "UNAUTHORIZED" },
      { status: 401 },
    );
  }

  const body = (await request.json().catch(() => null)) as { barcode?: unknown } | null;
  let barcode: string;
  try {
    barcode = normalizeBarcode(typeof body?.barcode === "string" ? body.barcode : "");
  } catch (err) {
    return errorResponse(token, 400, {
      error: err instanceof Error ? err.message : "Enter an 8-14 digit EAN/UPC barcode.",
      code: "VALIDATION_ERROR",
    });
  }

  try {
    const result = await lookupBarcode(barcode, {
      env: process.env,
      sessionKey: hashToken(token),
    });
    // Never persists anything (AC-14): Preview & Confirm / Pantry save are separate actions.
    return errorResponse(token, 200, result);
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    if (code === "RATE_LIMITED") {
      return errorResponse(token, 429, {
        error: "Too many AI requests in a short time. Please wait a minute and try again — nothing was saved.",
        code: "RATE_LIMITED",
      });
    }
    return errorResponse(token, 502, {
      error: "Barcode lookup is unavailable right now. Please photograph the nutrition label or enter the item manually.",
      code: "AI_PROVIDER_FAILED",
    });
  }
}
