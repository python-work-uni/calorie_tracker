// OpenRouter voice transcription pipeline (P3-T5, AC-13/AC-34; U5, Q-017).
// Server-only: resolves TRANSCRIPTION_MODEL (default xiaomi/mimo-v2.6-flash),
// validates audio MIME/size/duration budgets, shares the 20 req/min/session
// soft rate limit with AI calls, and retries once automatically on failure.

import { resolveTranscriptionConfig } from "./config.ts";
import { consumeSessionRateLimit, typedError } from "./client.ts";

export const AUDIO_MAX_BYTES = 3_670_016;
export const AUDIO_MAX_DURATION_SECONDS = 60;
export const AUDIO_ALLOWED_MIME_TYPES = ["audio/webm", "audio/mp4", "audio/ogg"] as const;

export interface AudioUploadMeta {
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
}

export type ValidatedAudioUpload = AudioUploadMeta;

export interface TranscribeInput {
  audioBase64: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
}

export interface TranscribeDeps {
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  sessionKey?: string;
}

export interface TranscribeResult {
  transcript: string;
  model: string;
  retried: boolean;
}

export function normalizeAudioMimeType(mimeType: string): string {
  return mimeType.split(";")[0].trim().toLowerCase();
}

export function decodedBase64Bytes(dataBase64: string): number {
  const trimmed = dataBase64.replace(/\s+/g, "");
  const padding = trimmed.endsWith("==") ? 2 : trimmed.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((trimmed.length * 3) / 4) - padding);
}

export function validateAudioUpload(meta: AudioUploadMeta): ValidatedAudioUpload {
  if (!meta || typeof meta !== "object") {
    throw new Error("Audio upload must be an object.");
  }
  const mimeType = normalizeAudioMimeType(
    typeof meta.mimeType === "string" ? meta.mimeType : "",
  );
  if (!(AUDIO_ALLOWED_MIME_TYPES as readonly string[]).includes(mimeType)) {
    throw new Error("Audio must be audio/webm, audio/mp4, or audio/ogg (U5).");
  }
  if (
    typeof meta.sizeBytes !== "number" ||
    !Number.isFinite(meta.sizeBytes) ||
    meta.sizeBytes <= 0
  ) {
    throw new Error("Audio recording must be non-empty.");
  }
  if (meta.sizeBytes > AUDIO_MAX_BYTES) {
    throw new Error("Audio recording must be at most 3.5 MB (U5).");
  }
  if (
    typeof meta.durationSeconds !== "number" ||
    !Number.isFinite(meta.durationSeconds) ||
    meta.durationSeconds <= 0
  ) {
    throw new Error("Audio duration must be positive.");
  }
  if (meta.durationSeconds > AUDIO_MAX_DURATION_SECONDS) {
    throw new Error("Audio recording must be at most 60 seconds (U5).");
  }
  return { mimeType, sizeBytes: meta.sizeBytes, durationSeconds: meta.durationSeconds };
}

function audioFormatFor(mimeType: string): string {
  const normalized = normalizeAudioMimeType(mimeType);
  if (normalized === "audio/ogg") return "ogg";
  if (normalized === "audio/mp4") return "mp4";
  return "webm";
}

async function attemptTranscription(
  input: TranscribeInput,
  apiKey: string,
  model: string,
  baseUrl: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "Transcribe the user's spoken meal description faithfully. Return only the plain transcript.",
              },
              {
                type: "input_audio",
                input_audio: {
                  data: input.audioBase64,
                  format: audioFormatFor(input.mimeType),
                },
              },
            ],
          },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Transcription provider responded with HTTP ${res.status}.`);
    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const content = payload?.choices?.[0]?.message?.content;
    let transcript = "";
    if (typeof content === "string") {
      transcript = content;
    } else if (Array.isArray(content)) {
      transcript = content
        .map((part) => {
          if (typeof part === "string") return part;
          const p = part as { text?: unknown };
          return typeof p?.text === "string" ? p.text : "";
        })
        .join("");
    }
    transcript = transcript.trim();
    if (!transcript) throw new Error("Transcription provider returned an empty transcript.");
    return transcript;
  } finally {
    clearTimeout(timer);
  }
}

export async function transcribeAudio(
  input: TranscribeInput,
  deps: TranscribeDeps = {},
): Promise<TranscribeResult> {
  const validated = validateAudioUpload({
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    durationSeconds: input.durationSeconds,
  });
  if (typeof input.audioBase64 !== "string" || !input.audioBase64.trim()) {
    throw new Error("Audio recording data must be non-empty.");
  }
  const decodedBytes = decodedBase64Bytes(input.audioBase64);
  if (decodedBytes <= 0) {
    throw new Error("Audio recording data must be non-empty.");
  }
  if (decodedBytes > AUDIO_MAX_BYTES) {
    throw new Error("Audio recording must be at most 3.5 MB (U5).");
  }
  validated.sizeBytes = Math.max(validated.sizeBytes, decodedBytes);

  const env = deps.env ?? process.env;
  const config = resolveTranscriptionConfig(env);
  if (!config.configured) {
    throw typedError(
      "TRANSCRIPTION_FAILED",
      "Voice transcription is not configured right now. Your recording was kept — you can retry or type your meal manually.",
    );
  }
  consumeSessionRateLimit(deps.sessionKey);

  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw typedError(
      "TRANSCRIPTION_FAILED",
      "Voice transcription is not configured right now. Your recording was kept — you can retry or type your meal manually.",
    );
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const transcript = await attemptTranscription(
        { ...input, ...validated },
        apiKey,
        config.model,
        config.baseUrl,
        config.timeoutMs,
        fetchImpl,
      );
      return { transcript, model: config.model, retried: attempt > 0 };
    } catch (err) {
      lastError = err;
    }
  }
  void lastError;
  throw typedError(
    "TRANSCRIPTION_FAILED",
    "Transcription is unavailable right now. Your recording was kept — retry or type your meal manually.",
  );
}
