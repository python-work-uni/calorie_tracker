"use client";

import { useEffect, useRef, useState } from "react";
import {
  r0,
  r1,
  type PreviewItem,
  type PreviewPantryCandidate,
  type PreviewState,
} from "./dashboard-shared";
import {
  derivePantryCandidate,
  fieldDisplayName,
  previewHasMissingRequiredValues,
  searchBadgeText,
} from "./preview-shared";

function PanelSpinner() {
  return <span className="spinner" data-spinner aria-hidden="true" />;
}

export function PreviewConfirmPanel({
  preview,
  confirming,
  onChangeItem,
  onRemoveItem,
  onCancel,
  onConfirm,
  onSavePantry,
  onRetake,
}: {
  preview: PreviewState;
  confirming: boolean;
  onChangeItem: (index: number, patch: Partial<PreviewItem>) => void;
  onRemoveItem: (index: number) => void;
  onCancel: () => void;
  onConfirm: () => void;
  onSavePantry: (candidate: PreviewPantryCandidate) => Promise<void>;
  onRetake: () => void;
}) {
  const [pantryMsg, setPantryMsg] = useState<string | null>(null);
  const [pantrySaving, setPantrySaving] = useState(false);
  const pantrySavingRef = useRef(false);
  const panelRef = useRef<HTMLElement | null>(null);

  // Bring Preview & Confirm into view and focus it when results arrive (P6-AC-5).
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    el.scrollIntoView({ block: "start" });
    el.focus({ preventScroll: true });
  }, []);

  const totals = preview.items.reduce(
    (acc, it) => ({
      kcal: acc.kcal + Number(it.kcal || 0),
      proteinG: acc.proteinG + Number(it.proteinG || 0),
      carbsG: acc.carbsG + Number(it.carbsG || 0),
      fatG: acc.fatG + Number(it.fatG || 0),
    }),
    { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
  );
  const missingRequired =
    previewHasMissingRequiredValues(preview.items) || preview.hasMissingRequiredValues === true;
  const effectivePantryCandidate = derivePantryCandidate(preview);
  const field = (label: string, el: React.ReactNode) => (
    <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
      {label}
      {el}
    </label>
  );

  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      className="card panel-focus"
      style={{ padding: 16, marginTop: 16, scrollMarginTop: 12 }}
      aria-label="Preview and confirm AI estimate"
    >
      <h2 style={{ marginTop: 0, fontSize: 17 }}>Preview &amp; Confirm</h2>
      <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
        Search: {searchBadgeText(preview.searchStatus)}
        {preview.providerUsed ? ` · provider: ${preview.providerUsed}` : ""}
      </p>
      {preview.fallbackUsed ? (
        <p>Fallback provider used for this estimate.</p>
      ) : null}
      {preview.flaggedFields && preview.flaggedFields.length > 0 ? (
        <div role="alert" style={{ display: "grid", gap: 4, color: "#b7791f", fontSize: 13 }}>
          {preview.flaggedFields.map((f) => (
            <p key={f} style={{ margin: 0 }}>
              {fieldDisplayName(f)} was unreadable or low-confidence — enter it manually before confirming.
            </p>
          ))}
        </div>
      ) : null}
      {preview.mode === "correction" && preview.originalKcal !== undefined ? (
        <p>
          kcal change: {r0(Math.abs(totals.kcal - preview.originalKcal))} kcal ({r0(preview.originalKcal)} →{" "}
          {r0(totals.kcal)})
        </p>
      ) : null}
      <div style={{ display: "grid", gap: 12 }}>
        {preview.items.map((item, i) => (
          <div key={i} style={{ display: "grid", gap: 8, borderTop: i > 0 ? "1px solid var(--border)" : undefined, paddingTop: i > 0 ? 10 : 0 }}>
            {item.assumptionNote ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>{item.assumptionNote}</p>
            ) : null}
            {field(
              `Preview item ${i + 1} name`,
              <input value={item.name} onChange={(e) => onChangeItem(i, { name: e.target.value })} />,
            )}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {field(
                `Preview item ${i + 1} calories (kcal)`,
                <input type="number" step="any" min="0" value={item.kcal} onChange={(e) => onChangeItem(i, { kcal: e.target.value })} />,
              )}
              {field(
                `Preview item ${i + 1} protein (g)`,
                <input type="number" step="any" min="0" value={item.proteinG} onChange={(e) => onChangeItem(i, { proteinG: e.target.value })} />,
              )}
              {field(
                `Preview item ${i + 1} carbs (g)`,
                <input type="number" step="any" min="0" value={item.carbsG} onChange={(e) => onChangeItem(i, { carbsG: e.target.value })} />,
              )}
              {field(
                `Preview item ${i + 1} fat (g)`,
                <input type="number" step="any" min="0" value={item.fatG} onChange={(e) => onChangeItem(i, { fatG: e.target.value })} />,
              )}
              {field(
                `Preview item ${i + 1} grams (optional)`,
                <input type="number" step="any" min="0" value={item.grams} onChange={(e) => onChangeItem(i, { grams: e.target.value })} />,
              )}
              {field(
                `Preview item ${i + 1} quantity (optional)`,
                <input type="number" step="any" min="0" value={item.quantity} onChange={(e) => onChangeItem(i, { quantity: e.target.value })} />,
              )}
              {field(
                `Preview item ${i + 1} unit (optional)`,
                <input value={item.unit} onChange={(e) => onChangeItem(i, { unit: e.target.value })} />,
              )}
            </div>
            <button type="button" className="btn btn-destructive" onClick={() => onRemoveItem(i)}>
              Remove item {i + 1}
            </button>
          </div>
        ))}
      </div>
      {preview.items.length > 1 ? (
        <p style={{ fontWeight: 600 }}>
          Subtotal: {r0(totals.kcal)} kcal · P {r1(totals.proteinG)}g · C {r1(totals.carbsG)}g · F {r1(totals.fatG)}g
        </p>
      ) : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
        {preview.mode === "photo" ? (
          <button type="button" className="btn btn-secondary" onClick={onRetake}>
            Retake photo
          </button>
        ) : null}
        {effectivePantryCandidate ? (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={missingRequired || pantrySaving}
            aria-busy={pantrySaving ? "true" : undefined}
            onClick={async () => {
              if (!effectivePantryCandidate || missingRequired || pantrySavingRef.current) return;
              pantrySavingRef.current = true;
              setPantrySaving(true);
              setPantryMsg(null);
              try {
                await onSavePantry(effectivePantryCandidate);
                setPantryMsg("Saved to Favorites/Pantry.");
              } catch {
                setPantryMsg("Could not save to Favorites/Pantry.");
              } finally {
                pantrySavingRef.current = false;
                setPantrySaving(false);
              }
            }}
          >
            {pantrySaving ? <><PanelSpinner />Saving…</> : "Save to Favorites/Pantry"}
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-primary"
          onClick={onConfirm}
          disabled={missingRequired || confirming}
          aria-busy={confirming ? "true" : undefined}
        >
          {confirming ? <><PanelSpinner />Saving…</> : "Confirm & Save"}
        </button>
      </div>
      {pantryMsg ? <p role="status">{pantryMsg}</p> : null}
    </section>
  );
}
