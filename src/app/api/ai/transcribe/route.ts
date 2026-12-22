import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions, validateSession } from "@/lib/auth";
import {
  AUDIO_MAX_BYTES,
  decodedBase64Bytes,
  transcribeAudio,
  validateAudioUpload,
} from "@/lib/ai/transcribe";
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
      { error: "Please sign in to transcribe voice recordings.", code: "UNAUTHORIZED" },
      { status: 401 },
    );
  }

  const body = (await request.json().catch(() => null)) as {
    audioBase64?: unknown;
    mimeType?: unknown;
    sizeBytes?: unknown;
    durationSeconds?: unknown;
  } | null;
  const audioBase64 = typeof body?.audioBase64 === "string" ? body.audioBase64 : "";
  if (!audioBase64.trim()) {
    return errorResponse(token, 400, {
      error: "Audio recording data is required.",
      code: "VALIDATION_ERROR",
    });
  }

  let validated: ReturnType<typeof validateAudioUpload>;
  try {
    validated = validateAudioUpload({
      mimeType: typeof body?.mimeType === "string" ? body.mimeType : "",
      sizeBytes: typeof body?.sizeBytes === "number" ? body.sizeBytes : 0,
      durationSeconds: typeof body?.durationSeconds === "number" ? body.durationSeconds : 0,
    });
    const decodedBytes = decodedBase64Bytes(audioBase64);
    if (decodedBytes <= 0) {
      throw new Error("Audio recording data must be non-empty.");
    }
    if (decodedBytes > AUDIO_MAX_BYTES) {
      throw new Error("Audio recording must be at most 3.5 MB (U5).");
    }
    validated = { ...validated, sizeBytes: Math.max(validated.sizeBytes, decodedBytes) };
  } catch (err) {
    return errorResponse(token, 400, {
      error: err instanceof Error ? err.message : "Invalid audio recording.",
      code: "VALIDATION_ERROR",
    });
  }

  try {
    const result = await transcribeAudio(
      {
        audioBase64,
        mimeType: validated.mimeType,
        sizeBytes: validated.sizeBytes,
        durationSeconds: validated.durationSeconds,
      },
      { env: process.env, sessionKey: hashToken(token) },
    );
    // Never persists anything (AC-14): the editable Meal description flows through Estimate.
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
      error: "Transcription is unavailable right now. Your recording was kept — retry or type your meal manually.",
      code: "TRANSCRIPTION_FAILED",
    });
  }
}
