import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule } from "./helpers.mjs";

// Phase 3 / P3-T5 & P3-T8 helpers (AC-3, AC-5, AC-13, AC-34; U5, Q-017).
// Contracts assumed (see TASKS.md "Phase 3 acceptance tests"):
// - src/lib/ai/config.ts exports resolveTranscriptionConfig(env?) defaulting to
//   OpenRouter model "xiaomi/mimo-v2.6-flash" (overridable via TRANSCRIPTION_MODEL),
//   timeoutMs: 20000, with no key values exposed.
// - src/lib/ai/transcribe.ts exports AUDIO_MAX_BYTES (3_670_016),
//   AUDIO_MAX_DURATION_SECONDS (60), validateAudioUpload, transcribeAudio.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OPENROUTER_KEY = "test-voice-openrouter-key-004";
const sampleAudioBase64 = Buffer.from("fake-webm-audio-bytes").toString("base64");

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function collectFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...collectFiles(full));
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

test("AC-3/AC-5/AC-13/P3-T5: resolveTranscriptionConfig defaults to xiaomi/mimo-v2.6-flash on OpenRouter (20s), supports TRANSCRIPTION_MODEL override, leaks no key", async () => {
  const { resolveTranscriptionConfig } = await loadModule("../src/lib/ai/config.ts", [
    "resolveTranscriptionConfig",
  ]);
  const def = resolveTranscriptionConfig({});
  assert.equal(def.provider, "openrouter");
  assert.equal(def.model, "xiaomi/mimo-v2.6-flash", "default TRANSCRIPTION_MODEL must be xiaomi/mimo-v2.6-flash (AC-13)");
  assert.equal(def.baseUrl, "https://openrouter.ai/api/v1");
  assert.equal(def.timeoutMs, 20000, "U5 transcription timeout is 20s");
  assert.equal(def.configured, false);

  const overridden = resolveTranscriptionConfig({
    OPENROUTER_API_KEY: OPENROUTER_KEY,
    TRANSCRIPTION_MODEL: "custom/audio-model-v2",
    OPENROUTER_BASE_URL: "https://example.test/openrouter/v1/",
  });
  assert.equal(overridden.model, "custom/audio-model-v2", "TRANSCRIPTION_MODEL env must override default with no code change");
  assert.equal(overridden.baseUrl, "https://example.test/openrouter/v1");
  assert.equal(overridden.configured, true);
  assert.ok(!JSON.stringify(overridden).includes(OPENROUTER_KEY), "transcription config must not expose API key (AC-3)");
});

test("AC-13/U5/P3-T5: validateAudioUpload accepts webm/mp4/ogg within 60s and 3.5 MB and rejects violations", async () => {
  const mod = await loadModule("../src/lib/ai/transcribe.ts", [
    "validateAudioUpload",
    "transcribeAudio",
  ]);
  assert.equal(mod.AUDIO_MAX_BYTES, 3_670_016);
  assert.equal(mod.AUDIO_MAX_DURATION_SECONDS, 60);

  for (const mimeType of ["audio/webm", "audio/webm;codecs=opus", "audio/mp4", "audio/ogg"]) {
    assert.doesNotThrow(() =>
      mod.validateAudioUpload({ mimeType, sizeBytes: 120_000, durationSeconds: 12 }),
    );
  }

  assert.throws(
    () => mod.validateAudioUpload({ mimeType: "video/mp4", sizeBytes: 1000, durationSeconds: 5 }),
    undefined,
    "unsupported MIME must reject",
  );
  assert.throws(
    () => mod.validateAudioUpload({ mimeType: "audio/webm", sizeBytes: 0, durationSeconds: 5 }),
    undefined,
    "empty audio must reject",
  );
  assert.throws(
    () => mod.validateAudioUpload({ mimeType: "audio/webm", sizeBytes: 3_670_017, durationSeconds: 10 }),
    undefined,
    "audio over 3.5 MB must reject (U5)",
  );
  assert.throws(
    () => mod.validateAudioUpload({ mimeType: "audio/webm", sizeBytes: 100_000, durationSeconds: 61 }),
    undefined,
    "audio over 60s must reject (U5)",
  );
});

test("AC-13/AC-34/U5/P3-T5: transcribeAudio makes 1 call on primary success and sends audio to OpenRouter with AbortSignal", async () => {
  const { transcribeAudio } = await loadModule("../src/lib/ai/transcribe.ts", [
    "transcribeAudio",
  ]);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init, body: JSON.parse(init.body) });
    return jsonResponse({
      choices: [{ message: { content: "two hundred grams of chicken breast and rice" } }],
    });
  };
  const result = await transcribeAudio(
    {
      audioBase64: sampleAudioBase64,
      mimeType: "audio/webm;codecs=opus",
      sizeBytes: 24_000,
      durationSeconds: 4,
    },
    { fetchImpl, env: { OPENROUTER_API_KEY: OPENROUTER_KEY }, sessionKey: "voice-ok-1" },
  );
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.startsWith("https://openrouter.ai/api/v1/chat/completions"));
  assert.equal(calls[0].body.model, "xiaomi/mimo-v2.6-flash");
  assert.ok(calls[0].init.signal instanceof AbortSignal, "transcription must carry AbortSignal (U5 20s)");
  assert.equal(result.transcript, "two hundred grams of chicken breast and rice");
  assert.equal(result.model, "xiaomi/mimo-v2.6-flash");
  assert.equal(result.retried, false);
});

test("AC-13/AC-34/AC-3/P3-T5: transcribeAudio retries once automatically on failure, then rejects with TRANSCRIPTION_FAILED leaking no key", async () => {
  const { transcribeAudio } = await loadModule("../src/lib/ai/transcribe.ts", [
    "transcribeAudio",
  ]);

  // First attempt fails with 502, automatic retry succeeds.
  let retryCalls = 0;
  const retryFetch = async () => {
    retryCalls += 1;
    if (retryCalls === 1) return jsonResponse({ error: "transient" }, 502);
    return jsonResponse({ choices: [{ message: { content: "one flat white" } }] });
  };
  const recovered = await transcribeAudio(
    { audioBase64: sampleAudioBase64, mimeType: "audio/webm", sizeBytes: 12_000, durationSeconds: 3 },
    { fetchImpl: retryFetch, env: { OPENROUTER_API_KEY: OPENROUTER_KEY }, sessionKey: "voice-retry-1" },
  );
  assert.equal(retryCalls, 2, "transient error must trigger exactly 1 automatic retry");
  assert.equal(recovered.transcript, "one flat white");
  assert.equal(recovered.retried, true);

  // Both attempts fail -> typed TRANSCRIPTION_FAILED, zero key leakage.
  let failCalls = 0;
  const failFetch = async () => {
    failCalls += 1;
    return jsonResponse({ error: "still down" }, 503);
  };
  let caught = null;
  try {
    await transcribeAudio(
      { audioBase64: sampleAudioBase64, mimeType: "audio/webm", sizeBytes: 12_000, durationSeconds: 3 },
      { fetchImpl: failFetch, env: { OPENROUTER_API_KEY: OPENROUTER_KEY }, sessionKey: "voice-fail-1" },
    );
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, "double transcription failure must reject");
  assert.equal(failCalls, 2, "must stop after 1 automatic retry (2 attempts total)");
  assert.equal(caught.code, "TRANSCRIPTION_FAILED");
  const serialized = `${caught.message} ${JSON.stringify(caught)}`;
  assert.ok(!serialized.includes(OPENROUTER_KEY), "transcription error must not leak OPENROUTER_API_KEY (AC-3)");
});

test("U5/P3-T5: transcribeAudio shares the 20 req/min/session soft rate limit with AI calls", async () => {
  const { consumeSessionRateLimit } = await loadModule("../src/lib/ai/client.ts", [
    "consumeSessionRateLimit",
  ]);
  const { transcribeAudio } = await loadModule("../src/lib/ai/transcribe.ts", [
    "transcribeAudio",
  ]);

  const sessionKey = "shared-rl-voice-session";
  for (let i = 0; i < 20; i += 1) {
    consumeSessionRateLimit(sessionKey);
  }

  let calls = 0;
  let caught = null;
  try {
    await transcribeAudio(
      { audioBase64: sampleAudioBase64, mimeType: "audio/webm", sizeBytes: 12_000, durationSeconds: 3 },
      {
        fetchImpl: async () => {
          calls += 1;
          return jsonResponse({ choices: [{ message: { content: "should not run" } }] });
        },
        env: { OPENROUTER_API_KEY: OPENROUTER_KEY },
        sessionKey,
      },
    );
  } catch (err) {
    caught = err;
  }

  assert.ok(caught, "21st request on shared session must be rejected by rate limit");
  assert.equal(caught.code, "RATE_LIMITED");
  assert.equal(calls, 0, "rate-limited transcription must make zero OpenRouter calls");
});

test("AC-13/P3-T8: Voice capture is wired to /api/ai/transcribe in Dashboard.tsx with zero SpeechRecognition usage anywhere in src/", () => {
  const dashboard = readFileSync(path.join(root, "src/app/Dashboard.tsx"), "utf8");
  assert.ok(
    dashboard.includes("/api/ai/transcribe"),
    "Dashboard.tsx must wire in-app voice capture to /api/ai/transcribe (P3-T8)",
  );
  assert.ok(
    !/<button[^>]*disabled[^>]*>Voice<\/button>/.test(dashboard),
    "Voice button in Dashboard.tsx must be enabled in Phase 3 (AC-8/AC-13)",
  );

  for (const file of collectFiles(path.join(root, "src"))) {
    const content = readFileSync(file, "utf8");
    assert.ok(
      !/\b(webkit)?SpeechRecognition\b/.test(content),
      `src file ${path.relative(root, file)} must never reference SpeechRecognition (AC-13)`,
    );
  }
});
