import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions, validateSession } from "@/lib/auth";
import { callAiStructured } from "@/lib/ai/client";
import { resolveAiConfig } from "@/lib/ai/config";
import { buildLabelPrompt, buildMealPhotoPrompt } from "@/lib/ai/vision-prompts";
import {
  scaleLabelToItem,
  validateLabelExtraction,
  validateMealPhotoItems,
  validatePhotoRequest,
} from "@/lib/ai/vision-schema";
import { hashToken } from "@/lib/session";
import { getSettings } from "@/lib/store";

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
      { error: "Please sign in to analyze photos.", code: "UNAUTHORIZED" },
      { status: 401 },
    );
  }

  const body = (await request.json().catch(() => null)) as unknown;
  let photoRequest: ReturnType<typeof validatePhotoRequest>;
  try {
    photoRequest = validatePhotoRequest(body);
  } catch (err) {
    return errorResponse(token, 400, {
      error: err instanceof Error ? err.message : "Invalid photo request.",
      code: "VALIDATION_ERROR",
    });
  }

  const settings = await getSettings();
  const prompt =
    photoRequest.mode === "label"
      ? buildLabelPrompt({
          gramsEaten: photoRequest.gramsEaten ?? 0,
          note: photoRequest.note,
        })
      : buildMealPhotoPrompt({
          note: photoRequest.note,
          photoCount: photoRequest.photos.length,
          foodDefaults: settings.foodDefaults,
        });

  const messages = [
    {
      role: "user",
      content: [
        { type: "text", text: prompt },
        ...photoRequest.photos.map((photo) => ({
          type: "image_url",
          image_url: { url: `data:${photo.mimeType};base64,${photo.dataBase64}` },
        })),
      ],
    },
  ];

  const config = resolveAiConfig(process.env, settings.aiSettings);
  try {
    const result = await callAiStructured(
      {
        messages,
        validate: (data) =>
          photoRequest.mode === "label"
            ? validateLabelExtraction(data)
            : validateMealPhotoItems(data),
      },
      {
        env: process.env,
        aiSettings: settings.aiSettings,
        sessionKey: hashToken(token),
        timeoutMs: config.visionTimeoutMs,
      },
    );

    if (photoRequest.mode === "label") {
      const scaled = scaleLabelToItem(
        result.data as ReturnType<typeof validateLabelExtraction>,
        photoRequest.gramsEaten ?? 0,
      );
      // Never persists anything (AC-14): only Confirm & Save via Server Action saves.
      return errorResponse(token, 200, {
        mode: "label",
        items: [scaled.item],
        flaggedFields: scaled.flaggedFields,
        hasMissingRequiredValues: scaled.hasMissingRequiredValues,
        pantryCandidate: scaled.pantryCandidate,
        providerUsed: result.providerUsed,
        fallbackUsed: result.fallbackUsed,
      });
    }

    const items = result.data as ReturnType<typeof validateMealPhotoItems>;
    return errorResponse(token, 200, {
      mode: "meal",
      items,
      flaggedFields: [],
      hasMissingRequiredValues: false,
      providerUsed: result.providerUsed,
      fallbackUsed: result.fallbackUsed,
    });
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    if (code === "RATE_LIMITED") {
      return errorResponse(token, 429, {
        error: "Too many AI requests in a short time. Please wait a minute and try again — nothing was saved.",
        code: "RATE_LIMITED",
      });
    }
    return errorResponse(token, 502, {
      error: "The vision provider could not analyze those photos right now. Your photos and note have been kept — please retry, or enter the item manually.",
      code: "AI_PROVIDER_FAILED",
      ...(photoRequest.note ? { partialManual: { name: photoRequest.note } } : {}),
    });
  }
}
