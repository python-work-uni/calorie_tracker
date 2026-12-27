import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions, validateSession } from "@/lib/auth";
import { callAiStructured } from "@/lib/ai/client";
import { applyExplicitValues, extractPartialManualValues, parseExplicitValues } from "@/lib/ai/explicit-values";
import { buildCorrectionPrompt } from "@/lib/ai/prompts";
import { appendNoWebResultClause, validateCorrectedItem } from "@/lib/ai/schema";
import { searchWeb } from "@/lib/search/web-search";
import { hashToken } from "@/lib/session";
import { getEntryById, getSettings } from "@/lib/store";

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
      { error: "Please sign in to use AI correction.", code: "UNAUTHORIZED" },
      { status: 401 },
    );
  }

  const body = (await request.json().catch(() => null)) as {
    entryId?: unknown;
    correctionText?: unknown;
    forceWebSearch?: unknown;
  } | null;
  const entryId = typeof body?.entryId === "string" ? body.entryId : "";
  const correctionText = typeof body?.correctionText === "string" ? body.correctionText : "";
  if (!entryId || !correctionText.trim() || correctionText.length > MAX_TEXT_CHARS) {
    return errorResponse(token, 400, {
      error: "Please give a correction instruction of up to 1000 characters for an existing entry.",
      code: "VALIDATION_ERROR",
    });
  }
  const forceWebSearch = body?.forceWebSearch === true;

  const entry = await getEntryById(entryId);
  if (!entry) {
    return errorResponse(token, 404, {
      error: "That entry could not be found. It may have been deleted.",
      code: "ENTRY_NOT_FOUND",
    });
  }

  const settings = await getSettings();
  const search = await searchWeb(`${entry.name} ${correctionText}`, {
    env: process.env,
    forceWebSearch,
  });
  const prompt = buildCorrectionPrompt({
    entry,
    correctionText,
    foodDefaults: settings.foodDefaults,
    webContext: search.context,
  });

  try {
    const result = await callAiStructured(
      {
        messages: [{ role: "user", content: prompt }],
        validate: (data) => validateCorrectedItem(data),
      },
      { env: process.env, aiSettings: settings.aiSettings, sessionKey: hashToken(token) },
    );

    // Explicit nutrient values in the correction are locked exactly (AC-9);
    // a grams figure in prose describes a component, so it is not forced.
    const explicit = parseExplicitValues(correctionText);
    const nutrientExplicit = {
      ...(explicit.kcal !== undefined ? { kcal: explicit.kcal } : {}),
      ...(explicit.proteinG !== undefined ? { proteinG: explicit.proteinG } : {}),
      ...(explicit.carbsG !== undefined ? { carbsG: explicit.carbsG } : {}),
      ...(explicit.fatG !== undefined ? { fatG: explicit.fatG } : {}),
    };
    let item = applyExplicitValues([result.data as ReturnType<typeof validateCorrectedItem>], nutrientExplicit)[0];
    if (search.noWebResult) item = appendNoWebResultClause([item])[0];

    const searchStatus = search.noWebResult
      ? "no-web-result"
      : search.status === "ok"
        ? "web-backed"
        : "ai-only";

    // Never mutates the entry (AC-14): only Confirm via Server Action saves.
    return errorResponse(token, 200, {
      originalEntryId: entry.id,
      item,
      searchStatus,
      providerUsed: result.providerUsed,
      fallbackUsed: result.fallbackUsed,
    });
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    const partialManual = extractPartialManualValues(correctionText);
    if (code === "RATE_LIMITED") {
      return errorResponse(token, 429, {
        error: "Too many AI requests in a short time. Please wait a minute and try again — nothing was changed.",
        code: "RATE_LIMITED",
        partialManual,
      });
    }
    return errorResponse(token, 502, {
      error: "The AI provider could not correct that entry right now. Your correction has been kept — please retry, or edit the entry manually.",
      code: "AI_PROVIDER_FAILED",
      partialManual,
    });
  }
}
