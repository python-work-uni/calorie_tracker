// Phase 10: estimate request/response handling is loaded on demand the first
// time the user taps Estimate, keeping its messages/parsing out of the
// initial dashboard bundle.
import type { PreviewState } from "./dashboard-shared";
import { toPreviewItem } from "./preview-shared";

export type EstimateOutcome =
  | { ok: true; preview: PreviewState }
  | { ok: false; message: string; partialManual: Record<string, unknown> | null };

export interface EstimateFlowHooks {
  onError: (error: { message: string; partialManual: Record<string, unknown> | null } | null) => void;
  announce: (message: string) => void;
  onPreview: (preview: PreviewState) => void;
}

export async function runEstimateFlow(
  text: string,
  force: boolean,
  hooks: EstimateFlowHooks,
): Promise<void> {
  hooks.onError(null);
  hooks.announce("Estimating your meal…");
  const outcome = await requestEstimate(text, force);
  if (!outcome.ok) {
    hooks.onError({ message: outcome.message, partialManual: outcome.partialManual });
    hooks.announce("Estimate failed. Your text was kept — please try again.");
    return;
  }
  hooks.onPreview(outcome.preview);
  hooks.announce("Estimate ready — review Preview & Confirm.");
}

export async function requestEstimate(
  text: string,
  force: boolean,
): Promise<EstimateOutcome> {
  try {
    const res = await fetch("/api/ai/estimate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, forceWebSearch: force }),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !data || !Array.isArray(data.items)) {
      const message =
        typeof data?.error === "string" && data.error
          ? data.error
          : "The AI provider could not estimate that meal right now. Your text has been kept — please retry, or enter it manually.";
      return {
        ok: false,
        message,
        partialManual:
          data?.partialManual && typeof data.partialManual === "object"
            ? (data.partialManual as Record<string, unknown>)
            : null,
      };
    }
    return {
      ok: true,
      preview: {
        mode: "estimate",
        items: (data.items as Array<Record<string, unknown>>).map(toPreviewItem),
        searchStatus: typeof data.searchStatus === "string" ? data.searchStatus : "ai-only",
        providerUsed: typeof data.providerUsed === "string" ? data.providerUsed : undefined,
        fallbackUsed: data.fallbackUsed === true,
      },
    };
  } catch {
    return {
      ok: false,
      message:
        "Could not reach the AI provider. Your text has been kept — please retry, or enter it manually.",
      partialManual: null,
    };
  }
}
