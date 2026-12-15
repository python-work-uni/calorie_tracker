// Unified AI provider configuration (P2-T1, AC-3/AC-5).
// Server-only: resolves OpenCode Go (primary) and OpenRouter (fallback)
// from env vars overlaid with non-secret Settings overrides. The returned
// summaries carry provider/model/baseUrl/configured only — never key values.

export type AiProviderId = "opencode_go" | "openrouter";

export interface AiSettingsOverride {
  primaryProvider?: AiProviderId | null;
  opencodeGoModel?: string;
  openrouterModel?: string;
}

export interface ProviderSummary {
  provider: AiProviderId;
  model: string;
  baseUrl: string;
  configured: boolean;
}

export interface AiConfig {
  primaryProvider: AiProviderId;
  fallbackProvider: AiProviderId;
  primary: ProviderSummary;
  fallback: ProviderSummary;
  providers: ProviderSummary[];
  timeoutMs: number;
}

const DEFAULTS: Record<
  AiProviderId,
  { model: string; baseUrl: string; modelEnv: string; baseUrlEnv: string; keyEnv: string }
> = {
  opencode_go: {
    model: "deepseek-v4.1-flash",
    baseUrl: "https://opencode.ai/zen/go/v1",
    modelEnv: "OPENCODE_GO_MODEL",
    baseUrlEnv: "OPENCODE_GO_BASE_URL",
    keyEnv: "OPENCODE_GO_API_KEY",
  },
  openrouter: {
    model: "deepseek/deepseek-v4.1-flash-1214",
    baseUrl: "https://openrouter.ai/api/v1",
    modelEnv: "OPENROUTER_MODEL",
    baseUrlEnv: "OPENROUTER_BASE_URL",
    keyEnv: "OPENROUTER_API_KEY",
  },
};

function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function parseProviderId(value: unknown): AiProviderId | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === "openrouter" || normalized === "opencode_go") return normalized;
  return undefined;
}

export function resolveAiConfig(
  env: Record<string, string | undefined> = process.env,
  aiSettings?: AiSettingsOverride | null,
): AiConfig {
  // Precedence: explicit Settings override > env AI_PRIMARY_PROVIDER > default opencode_go (AC-5).
  const primaryProvider: AiProviderId =
    parseProviderId(aiSettings?.primaryProvider) ??
    parseProviderId(env.AI_PRIMARY_PROVIDER) ??
    "opencode_go";
  const fallbackProvider: AiProviderId =
    primaryProvider === "opencode_go" ? "openrouter" : "opencode_go";

  const settingsModelFor = (provider: AiProviderId): string | undefined => {
    if (!aiSettings) return undefined;
    return nonEmpty(provider === "opencode_go" ? aiSettings.opencodeGoModel : aiSettings.openrouterModel);
  };

  const summaryFor = (provider: AiProviderId): ProviderSummary => {
    const d = DEFAULTS[provider];
    return {
      provider,
      model: settingsModelFor(provider) ?? nonEmpty(env[d.modelEnv]) ?? d.model,
      baseUrl: stripTrailingSlash(nonEmpty(env[d.baseUrlEnv]) ?? d.baseUrl),
      configured: Boolean(nonEmpty(env[d.keyEnv])),
    };
  };

  const primary = summaryFor(primaryProvider);
  const fallback = summaryFor(fallbackProvider);
  return {
    primaryProvider,
    fallbackProvider,
    primary,
    fallback,
    providers: [primary, fallback],
    timeoutMs: 15000,
  };
}

// Internal server-side key lookup for the client. Never part of any
// summary/result returned to callers or serialized to the browser (AC-3).
export function providerApiKey(
  provider: AiProviderId,
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  return nonEmpty(env[DEFAULTS[provider].keyEnv]);
}
