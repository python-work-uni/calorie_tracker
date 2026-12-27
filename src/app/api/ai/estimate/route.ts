import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions, validateSession } from "@/lib/auth";
import { callAiStructured } from "@/lib/ai/client";
import { applyExplicitValues, extractPartialManualValues, parseExplicitValues } from "@/lib/ai/explicit-values";
import { buildEstimatePrompt } from "@/lib/ai/prompts";
import { appendNoWebResultClause, validateEstimatedItems } from "@/lib/ai/schema";
import { searchWeb } from "@/lib/search/web-search";
import { hashToken } from "@/lib/session";
import { getSettings } from "@/lib/store";

// Up to 2 x 100s text attempts + Tavily/Firecrawl search + overhead (RYA-82).
export const maxDuration = 220;

const MAX_TEXT_CHARS = 1000;

function errorResponse(token: string, status: number, body: Record<string, unknown>) {
  const res = NextResponse.json(body, { status });
  // Renew the 180-day session cookie on valid use (AC-2).
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token || !(await validateSession(token))) {
    return NextResponse.json(
      { error: "Please sign in to use AI estimation.", code: "UNAUTHORIZED" },
      { status: 401 },
    );
  }

  const body = (await request.json().catch(() => null)) as {
    text?: unknown;
    forceWebSearch?: unknown;
  } | null;
  const text = typeof body?.text === "string" ? body.text : "";
  if (!text.trim() || text.length > MAX_TEXT_CHARS) {
    return errorResponse(token, 400, {
      error: "Please enter a meal description of up to 1000 characters.",
      code: "VALIDATION_ERROR",
    });
  }
  const forceWebSearch = body?.forceWebSearch === true;

  const settings = await getSettings();
  const search = await searchWeb(text, { env: process.env, forceWebSearch });
  const prompt = buildEstimatePrompt({
    text,
    foodDefaults: settings.foodDefaults,
    webContext: search.context,
  });

  try {
    const result = await callAiStructured(
      {
        messages: [{ role: "user", content: prompt }],
        validate: (data) => validateEstimatedItems(data),
      },
      { env: process.env, aiSettings: settings.aiSettings, sessionKey: hashToken(token) },
    );

    let items = applyExplicitValues(
      result.data as ReturnType<typeof validateEstimatedItems>,
      parseExplicitValues(text),
      text,
    );
    if (search.noWebResult) items = appendNoWebResultClause(items);

    const searchStatus = search.noWebResult
      ? "no-web-result"
      : search.status === "ok"
        ? "web-backed"
        : "ai-only";

    // Never persists anything (AC-14): only Confirm via Server Action saves.
    return errorResponse(token, 200, {
      items,
      searchStatus,
      providerUsed: result.providerUsed,
      fallbackUsed: result.fallbackUsed,
    });
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    const partialManual = { name: text, ...extractPartialManualValues(text) };
    if (code === "RATE_LIMITED") {
      return errorResponse(token, 429, {
        error: "Too many AI requests in a short time. Please wait a minute and try again — nothing was saved.",
        code: "RATE_LIMITED",
        partialManual,
      });
    }
    return errorResponse(token, 502, {
      error: "The AI provider could not estimate that meal right now. Your text has been kept — please retry, or enter it manually.",
      code: "AI_PROVIDER_FAILED",
      partialManual,
    });
  }
}
