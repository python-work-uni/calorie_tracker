"use client";

import { useRef, useState } from "react";
import type { DashboardSnapshot } from "@/lib/dashboard-data";
import type { OptimisticDraft } from "./dashboard-shared";

interface ManualItem {
  name: string;
  kcal: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
  grams: string;
  quantity: string;
  unit: string;
}

const blankItem = (): ManualItem => ({
  name: "", kcal: "", proteinG: "", carbsG: "", fatG: "", grams: "", quantity: "", unit: "",
});

function Spinner() {
  return <span className="spinner" data-spinner aria-hidden="true" />;
}

export function ManualEntryForm({
  date,
  onBeginOptimistic,
  onCommitOptimistic,
  onRollbackOptimistic,
  onAnnounce,
  prefill,
}: {
  date: string;
  onBeginOptimistic: (drafts: OptimisticDraft[]) => string[];
  onCommitOptimistic: (ids: string[], snapshot: DashboardSnapshot) => void;
  onRollbackOptimistic: (ids: string[]) => void;
  onAnnounce: (message: string) => void;
  prefill?: { nonce: number; values: Record<string, unknown> } | null;
}) {
  // "Enter manually" after an AI failure prefills (never saves) the form
  // with any partial values carried by the error response (AC-34). The
  // parent remounts this form (key = prefill nonce) so initial state picks
  // the prefill up without an effect.
  const initialItem = (): ManualItem => {
    if (!prefill) return blankItem();
    const v = prefill.values;
    const str = (value: unknown) =>
      value === null || value === undefined ? "" : String(value);
    return {
      name: typeof v.name === "string" ? v.name : "",
      kcal: str(v.kcal),
      proteinG: str(v.proteinG),
      carbsG: str(v.carbsG),
      fatG: str(v.fatG),
      grams: str(v.grams),
      quantity: str(v.quantity),
      unit: typeof v.unit === "string" ? v.unit : "",
    };
  };
  const [items, setItems] = useState<ManualItem[]>(() => [initialItem()]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  function setItem(i: number, patch: Partial<ManualItem>) {
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const { submitManualItems } = await import("./manual-save");
      await submitManualItems(items, date, {
        onBusy: setBusy,
        onError: setError,
        onAnnounce,
        onBeginOptimistic,
        onCommitOptimistic,
        onRollbackOptimistic,
        onSaved: () =>
          setItems((prev) =>
            JSON.stringify(prev) === JSON.stringify(items) ? [blankItem()] : prev,
          ),
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const field = (label: string, el: React.ReactNode) => (
    <label className="manual-field">
      {label}
      {el}
    </label>
  );

  return (
    <section id="manual-entry" className="card manual-entry-panel">
      <h2 className="manual-entry-title">Manual entry</h2>
      <p className="muted manual-entry-hint" suppressHydrationWarning>
        Saves to {date}. Grams XOR quantity+unit. Add another item to log a
        multi-item submission as one grouped card.
      </p>
      <form onSubmit={submit} className="manual-entry-form">
        {items.map((it, i) => (
          <div key={i} className="manual-entry-item">
            {field(
              i === 0 ? "Name" : `Item ${i + 1} name`,
              <input value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} />
            )}
            <div className="manual-entry-grid">
              {field(i === 0 ? "Calories (kcal)" : `Item ${i + 1} calories (kcal)`, <input type="number" step="any" min="0" value={it.kcal} onChange={(e) => setItem(i, { kcal: e.target.value })} />)}
              {field(i === 0 ? "Protein (g)" : `Item ${i + 1} protein (g)`, <input type="number" step="any" min="0" value={it.proteinG} onChange={(e) => setItem(i, { proteinG: e.target.value })} />)}
              {field(i === 0 ? "Carbs (g)" : `Item ${i + 1} carbs (g)`, <input type="number" step="any" min="0" value={it.carbsG} onChange={(e) => setItem(i, { carbsG: e.target.value })} />)}
              {field(i === 0 ? "Fat (g)" : `Item ${i + 1} fat (g)`, <input type="number" step="any" min="0" value={it.fatG} onChange={(e) => setItem(i, { fatG: e.target.value })} />)}
              {field(i === 0 ? "Grams (optional)" : `Item ${i + 1} grams (optional)`, <input type="number" step="any" min="0" value={it.grams} onChange={(e) => setItem(i, { grams: e.target.value })} />)}
              {i === 0 ? field("Quantity (optional)", <input type="number" step="any" min="0" value={it.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} />) : null}
              {i === 0 ? field("Unit (e.g. egg)", <input value={it.unit} onChange={(e) => setItem(i, { unit: e.target.value })} />) : null}
            </div>
            {items.length > 1 ? (
              <button
                type="button"
                className="btn btn-destructive"
                onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== i))}
              >
                Remove item {i + 1}
              </button>
            ) : null}
          </div>
        ))}
        <button type="button" className="btn btn-secondary" onClick={() => setItems((prev) => [...prev, blankItem()])}>
          Add another item
        </button>
        {error ? <p role="alert" className="manual-entry-error">{error}</p> : null}
        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy}
          aria-busy={busy ? "true" : undefined}
        >
          {busy ? <><Spinner />Adding…</> : "Add entry"}
        </button>
      </form>
    </section>
  );
}
