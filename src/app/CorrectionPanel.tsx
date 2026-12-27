"use client";

import { useEffect, useRef, useState } from "react";
import type { DayView } from "./actions";
import { r0, type AiErrorState, type PreviewState } from "./dashboard-shared";
import { forceWebSearchField, toPreviewItem } from "./preview-shared";

function Spinner() {
  return <span className="spinner" data-spinner aria-hidden="true" />;
}

// Phase 10: natural-language correction flow (+ its prompt UI) lives in its
// own client-loaded module so it stays out of the initial dashboard bundle
// until the user opens "Correct with AI".
export default function CorrectionPanel({
  entry,
  onCorrected,
  onCancel,
  onAnnounce,
}: {
  entry: DayView["entries"][number];
  onCorrected: (preview: PreviewState) => void;
  onCancel: () => void;
  onAnnounce: (message: string) => void;
}) {
  const [correctionText, setCorrectionText] = useState("");
  const [correctionForce, setCorrectionForce] = useState(false);
  const [correctionError, setCorrectionError] = useState<AiErrorState | null>(null);
  const [correctingBusy, setCorrectingBusy] = useState(false);
  const correctingBusyRef = useRef(false);
  const panelRef = useRef<HTMLElement | null>(null);

  // Bring the Correct with AI panel into view and focus it when opened (P6-AC-5).
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    el.scrollIntoView({ block: "start" });
    el.focus({ preventScroll: true });
  }, []);

  async function callCorrect() {
    if (correctingBusyRef.current) return;
    correctingBusyRef.current = true;
    setCorrectingBusy(true);
    setCorrectionError(null);
    onAnnounce("Correcting entry…");
    try {
      const res = await fetch("/api/ai/correct", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          entryId: entry.id,
          correctionText,
          ...forceWebSearchField(correctionForce),
        }),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      const item = data?.item as Record<string, unknown> | undefined;
      if (!res.ok || !data || !item) {
        const message =
          typeof data?.error === "string" && data.error
            ? data.error
            : "The AI provider could not correct that entry right now. Your correction has been kept — please retry.";
        setCorrectionError({
          message,
          partialManual:
            data?.partialManual && typeof data.partialManual === "object"
              ? (data.partialManual as Record<string, unknown>)
              : null,
        });
        onAnnounce("Correction failed. Your correction was kept — please try again.");
        return;
      }
      onCorrected({
        mode: "correction",
        items: [toPreviewItem(item)],
        searchStatus: typeof data.searchStatus === "string" ? data.searchStatus : "ai-only",
        providerUsed: typeof data.providerUsed === "string" ? data.providerUsed : undefined,
        fallbackUsed: data.fallbackUsed === true,
        originalEntryId: entry.id,
        originalKcal: entry.kcal,
      });
      onAnnounce("Correction ready — review Preview & Confirm.");
    } catch {
      setCorrectionError({
        message: "Could not reach the AI provider. Your correction has been kept — please retry.",
        partialManual: null,
      });
      onAnnounce("Correction failed. Your correction was kept — please try again.");
    } finally {
      correctingBusyRef.current = false;
      setCorrectingBusy(false);
    }
  }

  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      className="card panel-focus"
      style={{ padding: 16, marginTop: 16, scrollMarginTop: 12 }}
      aria-label="Correct entry with AI"
    >
      <h2 style={{ marginTop: 0, fontSize: 17 }}>Correct with AI</h2>
      <p className="muted" style={{ fontSize: 13 }}>
        Correcting: {entry.name} ({r0(entry.kcal)} kcal)
      </p>
      <div style={{ display: "grid", gap: 8 }}>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
          Correction instruction
          <textarea
            rows={2}
            value={correctionText}
            onChange={(e) => setCorrectionText(e.target.value)}
          />
        </label>
        <label className="check-label">
          <input
            type="checkbox"
            checked={correctionForce}
            onChange={(e) => setCorrectionForce(e.target.checked)}
          />
          Force web search
        </label>
        {correctionError ? (
          <>
            <p role="alert" style={{ color: "var(--danger)", margin: 0 }}>{correctionError.message}</p>
            <p className="muted" style={{ fontSize: 13, margin: 0 }}>
              Your correction text is kept above. Retry, or use Edit on the entry to change it manually.
            </p>
          </>
        ) : null}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={correctingBusy}
            aria-busy={correctingBusy ? "true" : undefined}
            onClick={() => void callCorrect()}
          >
            {correctingBusy ? <><Spinner />Correcting…</> : "Correct"}
          </button>
          {correctionError ? (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={correctingBusy}
              aria-busy={correctingBusy ? "true" : undefined}
              onClick={() => void callCorrect()}
            >
              {correctingBusy ? <><Spinner />Retrying…</> : "Retry"}
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>
      </div>
    </section>
  );
}
