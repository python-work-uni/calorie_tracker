// Unified OpenAI-compatible structured-output client (P2-T1, AC-5/AC-34).
// Calls the primary provider once; on timeout/network/HTTP error, malformed
// JSON, schema-validation failure, or a missing primary key, retries exactly
// once on the fallback provider. Terminal failure rejects with a typed,
// plain-language error that never contains API-key values. An injectable
// fetch transport keeps automated tests fully offline (no live keys).

import { createHash, randomUUID } from "node:crypto";
import { providerApiKey, resolveAiConfig, type AiSettingsOverride, type ProviderSummary } from "./config.ts";

export interface AiMessage {
  role: string;
  // String now; multimodal parts (text/image blocks) are accepted as-is so
  // Phase 3 vision submissions can reuse this client unchanged.
  content: unknown;
}

export interface CallAiRequest {
  messages: AiMessage[];
  validate?: (data: unknown) => unknown;
}

export interface CallAiDeps {
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  aiSettings?: AiSettingsOverride | null;
  sessionKey?: string;
  timeoutMs?: number;
}

export interface CallAiResult {
  data: unknown;
  providerUsed: string;
  provider: string;
  fallbackUsed: boolean;
  model: string;
}

const RATE_LIMIT_PER_MINUTE = 20;
const RATE_WINDOW_MS = 60_000;
const rateWindows = new Map<string, number[]>();

export function typedError(code: string, message: string): Error {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

function enforceRateLimit(sessionKey: string | undefined): void {
  if (!sessionKey) return;
  const now = Date.now();
  const kept = (rateWindows.get(sessionKey) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (kept.length >= RATE_LIMIT_PER_MINUTE) {
    rateWindows.set(sessionKey, kept);
    throw typedError(
      "RATE_LIMITED",
      "Too many AI requests in a short time. Please wait a minute and try again — nothing was saved.",
    );
  }
  kept.push(now);
  rateWindows.set(sessionKey, kept);
}

// Shared 20 req/min/session soft rate limit for Phase 2 & Phase 3 calls
// (text, correction, vision, transcription, Tavily barcode fallback).
export function consumeSessionRateLimit(sessionKey: string | undefined): void {
  enforceRateLimit(sessionKey);
}

function parseMessageContent(payload: unknown): unknown {
  const choices = (payload as { choices?: Array<{ message?: { content?: unknown } }> })?.choices;
  const content = choices?.[0]?.message?.content;
  if (typeof content === "string") return JSON.parse(content);
  if (Array.isArray(content)) {
    const text = content
      .map((part) => {
        if (typeof part === "string") return part;
        const p = part as { text?: unknown };
        return typeof p?.text === "string" ? p.text : "";
      })
      .join("");
    return JSON.parse(text);
  }
  if (content && typeof content === "object") return content;
  throw new Error("AI provider returned no structured content.");
}

// OpenCode Go routes requests by session and expects a stable, opaque
// x-opencode-session value per conversation (not derived from the API key).
function opencodeSessionId(sessionKey: string | undefined): string {
  const key = sessionKey?.trim();
  if (!key) return randomUUID();
  return createHash("sha256")
    .update(`calorie-tracker-opencode-session:${key}`)
    .digest("hex")
    .slice(0, 32);
}

async function attemptProvider(
  summary: ProviderSummary,
  apiKey: string,
  request: CallAiRequest,
  deps: CallAiDeps,
  timeoutMs: number,
): Promise<unknown> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
      "user-agent": "calorie-tracker-pwa/1.0",
    };
    if (summary.provider === "opencode_go") {
      headers["x-opencode-session"] = opencodeSessionId(deps.sessionKey);
    }
    const res = await fetchImpl(`${summary.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: summary.model,
        messages: request.messages,
        response_format: { type: "json_object" },
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`AI provider responded with HTTP ${res.status}.`);
    const payload: unknown = await res.json();
    const data = parseMessageContent(payload);
    return request.validate ? request.validate(data) : data;
  } finally {
    clearTimeout(timer);
  }
}

export async function callAiStructured(
  request: CallAiRequest,
  deps: CallAiDeps = {},
): Promise<CallAiResult> {
  const env = deps.env ?? process.env;
  const config = resolveAiConfig(env, deps.aiSettings);
  consumeSessionRateLimit(deps.sessionKey);
  const timeoutMs = deps.timeoutMs ?? config.timeoutMs;

  let lastError: unknown = null;
  for (const summary of config.providers) {
    const apiKey = providerApiKey(summary.provider, env);
    if (!apiKey) {
      lastError = new Error(`No API key configured for provider ${summary.provider}.`);
      continue;
    }
    try {
      const data = await attemptProvider(summary, apiKey, request, deps, timeoutMs);
      return {
        data,
        providerUsed: summary.provider,
        provider: summary.provider,
        fallbackUsed: summary.provider !== config.primaryProvider,
        model: summary.model,
      };
    } catch (err) {
      lastError = err;
    }
  }
  void lastError;
  throw typedError(
    "AI_PROVIDER_FAILED",
    "The AI provider could not complete that request. Your text has been kept — please retry, or enter the item manually.",
  );
}
