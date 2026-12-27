import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers.mjs";

// Phase 2 / P2-T1 (AC-3, AC-5, AC-34; U5 budgets in TASKS.md).
// Contracts assumed (see TASKS.md "Phase 2 acceptance tests"):
// - src/lib/ai/config.ts exports resolveAiConfig(env?, aiSettings?) returning
//   { primaryProvider, fallbackProvider, primary, fallback, providers,
//     timeoutMs } with provider summaries { provider, model, baseUrl,
//     configured } and NO API-key values anywhere in the result.
// - src/lib/ai/client.ts exports callAiStructured(request, deps?) where
//   request = { messages }, deps = { fetchImpl, env, aiSettings, sessionKey },
//   resolving { data, providerUsed, fallbackUsed, model } or rejecting with
//   an Error carrying .code ("AI_PROVIDER_FAILED" | "RATE_LIMITED").

const PRIMARY_KEY = "test-key-primary-0001";
const FALLBACK_KEY = "test-key-fallback-0002";
const envWithKeys = {
  OPENCODE_GO_API_KEY: PRIMARY_KEY,
  OPENROUTER_API_KEY: FALLBACK_KEY,
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function openAiBody(payload) {
  return {
    choices: [{ message: { content: JSON.stringify(payload) } }],
  };
}

const validPayload = {
  items: [
    {
      name: "chicken breast",
      kcal: 250,
      proteinG: 46,
      carbsG: 0,
      fatG: 5,
      grams: 200,
      assumptionNote: "assumed raw skinless chicken breast",
    },
  ],
};

const messages = [{ role: "user", content: "estimate 200g chicken breast" }];

test("AC-5/P2-T1: default config is OpenCode Go primary, OpenRouter fallback, U5 100s timeout, no keys exposed", async () => {
  const { resolveAiConfig } = await loadModule("../src/lib/ai/config.ts", [
    "resolveAiConfig",
  ]);
  const cfg = resolveAiConfig({}, undefined);
  assert.equal(cfg.primaryProvider, "opencode_go");
  assert.equal(cfg.fallbackProvider, "openrouter");
  assert.equal(cfg.primary.model, "deepseek-v4.1-flash");
  assert.equal(cfg.primary.baseUrl, "https://opencode.ai/zen/go/v1");
  assert.equal(cfg.fallback.model, "deepseek/deepseek-v4.1-flash-1214");
  assert.equal(cfg.fallback.baseUrl, "https://openrouter.ai/api/v1");
  assert.equal(cfg.timeoutMs, 100000, "U5 AI provider timeout is 100s");
  assert.equal(cfg.primary.configured, false, "no primary key in env => not configured");
  assert.equal(cfg.fallback.configured, false);

  const withKeys = resolveAiConfig(envWithKeys, undefined);
  assert.equal(withKeys.primary.configured, true);
  assert.equal(withKeys.fallback.configured, true);
  const serialized = JSON.stringify(withKeys);
  assert.ok(!serialized.includes(PRIMARY_KEY), "config result must not contain the primary API key (AC-3)");
  assert.ok(!serialized.includes(FALLBACK_KEY), "config result must not contain the fallback API key (AC-3)");
});

test("AC-5/P2-T1: env model/base-url overrides apply; Settings primary/model overrides win over env; empty Settings model falls back", async () => {
  const { resolveAiConfig } = await loadModule("../src/lib/ai/config.ts", [
    "resolveAiConfig",
  ]);
  const env = {
    ...envWithKeys,
    OPENCODE_GO_MODEL: "env-primary-model",
    OPENCODE_GO_BASE_URL: "https://example.test/zen/v1",
    OPENROUTER_MODEL: "env-fallback-model",
    OPENROUTER_BASE_URL: "https://example.test/router/v1",
  };
  const fromEnv = resolveAiConfig(env, undefined);
  assert.equal(fromEnv.primary.model, "env-primary-model");
  assert.equal(fromEnv.primary.baseUrl, "https://example.test/zen/v1");
  assert.equal(fromEnv.fallback.model, "env-fallback-model");
  assert.equal(fromEnv.fallback.baseUrl, "https://example.test/router/v1");

  const fromSettings = resolveAiConfig(env, {
    primaryProvider: "openrouter",
    opencodeGoModel: "settings-primary-model",
    openrouterModel: "settings-fallback-model",
  });
  assert.equal(fromSettings.primaryProvider, "openrouter", "Settings primary provider overrides the default");
  assert.equal(fromSettings.fallbackProvider, "opencode_go");
  assert.equal(fromSettings.primary.model, "settings-fallback-model", "Settings model override beats env model");
  assert.equal(fromSettings.fallback.model, "settings-primary-model");

  const emptySettingsModel = resolveAiConfig(env, {
    primaryProvider: null,
    opencodeGoModel: "",
    openrouterModel: "settings-fallback-model",
  });
  assert.equal(emptySettingsModel.primaryProvider, "opencode_go", "null Settings primary keeps the default");
  assert.equal(emptySettingsModel.primary.model, "env-primary-model", "empty Settings model falls back to env");
});

test("AC-5/AC-34/P2-T1: primary success makes exactly 1 call to the primary chat/completions endpoint with structured output", async () => {
  const { callAiStructured } = await loadModule("../src/lib/ai/client.ts", [
    "callAiStructured",
  ]);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init, body: JSON.parse(init.body) });
    return jsonResponse(openAiBody(validPayload));
  };
  const result = await callAiStructured(
    { messages },
    { fetchImpl, env: envWithKeys, sessionKey: "client-success-1" }
  );
  assert.equal(calls.length, 1, "primary success must make exactly 1 provider call");
  assert.ok(
    calls[0].url.startsWith("https://opencode.ai/zen/go/v1"),
    `primary call must go to the OpenCode Go base URL, got ${calls[0].url}`
  );
  assert.ok(calls[0].url.endsWith("/chat/completions"), "client must call chat/completions");
  assert.equal(calls[0].body.model, "deepseek-v4.1-flash");
  assert.ok(calls[0].body.response_format, "structured output must be requested via response_format");
  assert.ok(
    calls[0].init.signal instanceof AbortSignal,
    "provider call must carry an AbortSignal so the U5 100s timeout can fire"
  );
  const headers = calls[0].init.headers;
  const authorization =
    typeof headers?.get === "function"
      ? headers.get("authorization")
      : Array.isArray(headers)
        ? headers.find(([k]) => String(k).toLowerCase() === "authorization")?.[1]
        : headers?.Authorization ?? headers?.authorization;
  assert.equal(
    authorization,
    `Bearer ${PRIMARY_KEY}`,
    "primary call must authenticate server-side with the primary key"
  );
  assert.equal(result.providerUsed ?? result.provider, "opencode_go");
  assert.equal(result.fallbackUsed, false);
  assert.deepEqual(result.data, validPayload);
});

test("AC-5/P2-T1: OpenCode Go requests send a stable x-opencode-session and app user agent", async () => {
  const { callAiStructured } = await loadModule("../src/lib/ai/client.ts", [
    "callAiStructured",
  ]);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), headers: init.headers });
    return jsonResponse(openAiBody(validPayload));
  };
  const headerValue = (headers, name) => {
    if (!headers) return undefined;
    if (typeof headers.get === "function") return headers.get(name) ?? undefined;
    if (Array.isArray(headers)) {
      return headers.find(([k]) => String(k).toLowerCase() === name)?.[1];
    }
    const match = Object.entries(headers).find(([k]) => k.toLowerCase() === name);
    return match?.[1];
  };
  await callAiStructured({ messages }, { fetchImpl, env: envWithKeys, sessionKey: "session-alpha" });
  await callAiStructured({ messages }, { fetchImpl, env: envWithKeys, sessionKey: "session-alpha" });
  await callAiStructured({ messages }, { fetchImpl, env: envWithKeys, sessionKey: "session-beta" });
  const first = headerValue(calls[0].headers, "x-opencode-session");
  const second = headerValue(calls[1].headers, "x-opencode-session");
  const other = headerValue(calls[2].headers, "x-opencode-session");
  assert.ok(
    typeof first === "string" && first.length >= 16,
    "OpenCode Go requests must send a non-trivial x-opencode-session header"
  );
  assert.equal(first, second, "x-opencode-session must stay stable for the same session");
  assert.notEqual(first, other, "different sessions must get different routing ids");
  assert.ok(
    !first.includes(PRIMARY_KEY) && !first.includes("session-alpha"),
    "the routing id must not expose the API key or raw session key"
  );
  assert.equal(
    headerValue(calls[0].headers, "user-agent"),
    "calorie-tracker-pwa/1.0",
    "requests must identify the app with its own user agent"
  );
});

test("AC-34/P2-T1: primary timeout triggers exactly 1 fallback retry on OpenRouter (2 calls total)", async () => {
  const { callAiStructured } = await loadModule("../src/lib/ai/client.ts", [
    "callAiStructured",
  ]);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    if (calls.length === 1) {
      const err = new Error("The operation timed out");
      err.name = "TimeoutError";
      throw err;
    }
    return jsonResponse(openAiBody(validPayload));
  };
  const result = await callAiStructured(
    { messages },
    { fetchImpl, env: envWithKeys, sessionKey: "client-timeout-1" }
  );
  assert.equal(calls.length, 2, "timeout must trigger exactly 1 fallback retry");
  assert.ok(calls[1].url.startsWith("https://openrouter.ai/api/v1"), "retry must go to the fallback provider");
  assert.equal(calls[1].body.model, "deepseek/deepseek-v4.1-flash-1214", "retry must use the fallback model");
  assert.equal(result.providerUsed ?? result.provider, "openrouter");
  assert.equal(result.fallbackUsed, true);
  assert.deepEqual(result.data, validPayload);
});

test("AC-34/P2-T1: primary 5xx and malformed JSON each trigger exactly 1 fallback retry", async () => {
  const { callAiStructured } = await loadModule("../src/lib/ai/client.ts", [
    "callAiStructured",
  ]);

  // Primary returns HTTP 500, fallback succeeds.
  let calls = [];
  let fetchImpl = async (url) => {
    calls.push(String(url));
    if (calls.length === 1) return jsonResponse({ error: "boom" }, 500);
    return jsonResponse(openAiBody(validPayload));
  };
  const after5xx = await callAiStructured(
    { messages },
    { fetchImpl, env: envWithKeys, sessionKey: "client-5xx-1" }
  );
  assert.equal(calls.length, 2, "primary 5xx must trigger exactly 1 fallback retry");
  assert.equal(after5xx.fallbackUsed, true);

  // Primary returns unparseable message content, fallback succeeds.
  calls = [];
  fetchImpl = async (url) => {
    calls.push(String(url));
    if (calls.length === 1) {
      return jsonResponse({ choices: [{ message: { content: "not json{" } }] });
    }
    return jsonResponse(openAiBody(validPayload));
  };
  const afterBadJson = await callAiStructured(
    { messages },
    { fetchImpl, env: envWithKeys, sessionKey: "client-badjson-1" }
  );
  assert.equal(calls.length, 2, "malformed primary JSON must trigger exactly 1 fallback retry");
  assert.equal(afterBadJson.fallbackUsed, true);
  assert.deepEqual(afterBadJson.data, validPayload);
});

test("AC-34/P2-T1: missing primary key skips straight to the fallback provider (no primary call)", async () => {
  const { callAiStructured } = await loadModule("../src/lib/ai/client.ts", [
    "callAiStructured",
  ]);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return jsonResponse(openAiBody(validPayload));
  };
  const result = await callAiStructured(
    { messages },
    { fetchImpl, env: { OPENROUTER_API_KEY: FALLBACK_KEY }, sessionKey: "client-noprimary-1" }
  );
  assert.equal(calls.length, 1, "only the fallback call may be made when the primary key is missing");
  assert.ok(calls[0].url.startsWith("https://openrouter.ai/api/v1"));
  assert.equal(result.fallbackUsed, true);
});

test("AC-34/AC-3/P2-T1: both providers failing rejects with a typed plain-language error leaking no keys, after exactly 2 calls", async () => {
  const { callAiStructured } = await loadModule("../src/lib/ai/client.ts", [
    "callAiStructured",
  ]);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return jsonResponse({ error: "upstream down" }, 503);
  };
  let caught = null;
  try {
    await callAiStructured(
      { messages },
      { fetchImpl, env: envWithKeys, sessionKey: "client-bothfail-1" }
    );
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, "both providers failing must reject, never resolve with invented data");
  assert.equal(calls.length, 2, "exactly primary + 1 fallback attempt");
  assert.equal(caught.code, "AI_PROVIDER_FAILED", "terminal failure must carry code AI_PROVIDER_FAILED");
  assert.ok(
    typeof caught.message === "string" && caught.message.length > 0,
    "terminal failure must carry a plain-language message"
  );
  const serialized = `${caught.message} ${JSON.stringify(caught)}`;
  assert.ok(!serialized.includes(PRIMARY_KEY), "error must not leak the primary key (AC-3)");
  assert.ok(!serialized.includes(FALLBACK_KEY), "error must not leak the fallback key (AC-3)");
});

test("U5/P2-T1: soft rate limit allows 20 AI requests/minute/session and rejects the 21st before any provider call", async () => {
  const { callAiStructured } = await loadModule("../src/lib/ai/client.ts", [
    "callAiStructured",
  ]);
  let callCount = 0;
  const fetchImpl = async () => {
    callCount += 1;
    return jsonResponse(openAiBody(validPayload));
  };
  const deps = { fetchImpl, env: envWithKeys, sessionKey: "client-ratelimit-session" };
  for (let i = 0; i < 20; i += 1) {
    await callAiStructured({ messages }, deps);
  }
  assert.equal(callCount, 20, "the first 20 requests in the window must reach the provider");
  let caught = null;
  try {
    await callAiStructured({ messages }, deps);
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, "the 21st request within a minute must be rejected by the soft rate limit");
  assert.equal(caught.code, "RATE_LIMITED");
  assert.equal(callCount, 20, "a rate-limited request must make zero provider calls");
});
