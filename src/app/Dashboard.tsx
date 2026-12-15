"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  addManualEntries,
  addManualEntry,
  applyGoal,
  changePasscode,
  confirmAiEntries,
  confirmEntryCorrection,
  deleteEntry,
  editEntry,
  getDay,
  logout,
  overrideGoal,
  saveAiSettings,
  saveFoodDefaults,
  saveTheme,
  scaleEntryByGrams,
  scaleEntryByMultiplier,
  undoDeleteEntry,
  type ConfirmedAiItem,
  type DayView,
} from "./actions";
import { calorieColour } from "@/lib/colour";
import { localDateKey, shiftLocalDate } from "@/lib/dates";
import {
  ACTIVITY_LEVELS,
  calculateTdee,
  goalFromSelection,
  type TdeeResult,
} from "@/lib/tdee";

const r1 = (n: number) => Math.round(n * 10) / 10;
const r0 = (n: number) => Math.round(n);

function todayKey(): string {
  return localDateKey(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
}

// Applies the persisted theme preference to <html> (AC-31). "system"
// removes the attribute so the CSS prefers-color-scheme rules apply
// (AMOLED true-black in dark mode).
function applyThemeSetting(t: "system" | "light" | "dark") {
  const root = document.documentElement;
  if (t === "system") delete root.dataset.theme;
  else root.dataset.theme = t;
}

interface PreviewItem {
  name: string;
  kcal: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
  grams: string;
  quantity: string;
  unit: string;
  assumptionNote: string;
}

interface PreviewState {
  mode: "estimate" | "correction";
  items: PreviewItem[];
  searchStatus: string;
  providerUsed?: string;
  fallbackUsed: boolean;
  originalEntryId?: string;
  originalKcal?: number;
}

interface AiErrorState {
  message: string;
  partialManual: Record<string, unknown> | null;
}

function toPreviewItem(item: Record<string, unknown>): PreviewItem {
  const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  return {
    name: str(item.name),
    kcal: str(item.kcal),
    proteinG: str(item.proteinG),
    carbsG: str(item.carbsG),
    fatG: str(item.fatG),
    grams: str(item.grams),
    quantity: str(item.quantity),
    unit: str(item.unit),
    assumptionNote: str(item.assumptionNote),
  };
}

function fromPreviewItem(item: PreviewItem): ConfirmedAiItem {
  const grams = item.grams ? Number(item.grams) : null;
  return {
    name: item.name.trim(),
    kcal: Number(item.kcal || 0),
    proteinG: Number(item.proteinG || 0),
    carbsG: Number(item.carbsG || 0),
    fatG: Number(item.fatG || 0),
    grams,
    quantity: grams ? null : item.quantity ? Number(item.quantity) : null,
    unit: grams ? null : item.unit.trim() ? item.unit.trim() : null,
    assumptionNote: item.assumptionNote || null,
  };
}

function searchBadgeText(searchStatus: string): string {
  if (searchStatus === "web-backed") return "web-backed";
  if (searchStatus === "no-web-result") return "No web result found";
  if (searchStatus === "ai-only") return "AI-only";
  return searchStatus;
}

export default function Dashboard() {
  const [date, setDate] = useState<string>(() => todayKey());
  const [day, setDay] = useState<DayView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undoId, setUndoId] = useState<string | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Phase 2 AI text logging / correction state (P2-T6, P2-T7).
  const [mealText, setMealText] = useState("");
  const [forceWebSearch, setForceWebSearch] = useState(false);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [estimateError, setEstimateError] = useState<AiErrorState | null>(null);
  const [correctingEntry, setCorrectingEntry] = useState<DayView["entries"][number] | null>(null);
  const [correctionText, setCorrectionText] = useState("");
  const [correctionForce, setCorrectionForce] = useState(false);
  const [correctionError, setCorrectionError] = useState<AiErrorState | null>(null);
  const [manualPrefill, setManualPrefill] = useState<{
    nonce: number;
    values: Record<string, unknown>;
  } | null>(null);

  const load = useCallback(async (d: string) => {
    try {
      setDay(await getDay(d));
      setError(null);
    } catch {
      setError("Could not load this day. Your entries were not changed — please reload.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    getDay(todayKey())
      .then((d) => {
        if (!cancelled) {
          setDay(d);
          setError(null);
          applyThemeSetting(d.settings.theme);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError("Could not load this day. Your entries were not changed — please reload.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const totals = useMemo(() => {
    const entries = day?.entries ?? [];
    return entries.reduce(
      (acc, e) => ({
        kcal: acc.kcal + e.kcal,
        proteinG: acc.proteinG + e.proteinG,
        carbsG: acc.carbsG + e.carbsG,
        fatG: acc.fatG + e.fatG,
      }),
      { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 }
    );
  }, [day]);

  async function refresh() {
    if (date) await load(date);
  }

  async function onDelete(id: string) {
    await deleteEntry(id);
    setUndoId(id);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndoId(null), 10000);
    await refresh();
  }

  async function onUndo(id: string) {
    await undoDeleteEntry(id);
    setUndoId(null);
    await refresh();
  }

  async function callEstimate() {
    setEstimateError(null);
    try {
      const res = await fetch("/api/ai/estimate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: mealText, forceWebSearch }),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok || !data || !Array.isArray(data.items)) {
        setEstimateError({
          message:
            typeof data?.error === "string" && data.error
              ? data.error
              : "The AI provider could not estimate that meal right now. Your text has been kept — please retry, or enter it manually.",
          partialManual:
            data?.partialManual && typeof data.partialManual === "object"
              ? (data.partialManual as Record<string, unknown>)
              : null,
        });
        return;
      }
      setPreview({
        mode: "estimate",
        items: (data.items as Array<Record<string, unknown>>).map(toPreviewItem),
        searchStatus: typeof data.searchStatus === "string" ? data.searchStatus : "ai-only",
        providerUsed: typeof data.providerUsed === "string" ? data.providerUsed : undefined,
        fallbackUsed: data.fallbackUsed === true,
      });
    } catch {
      setEstimateError({
        message:
          "Could not reach the AI provider. Your text has been kept — please retry, or enter it manually.",
        partialManual: null,
      });
    }
  }

  async function callCorrect() {
    if (!correctingEntry) return;
    const entry = correctingEntry;
    setCorrectionError(null);
    try {
      const res = await fetch("/api/ai/correct", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          entryId: entry.id,
          correctionText,
          forceWebSearch: correctionForce,
        }),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      const item = data?.item as Record<string, unknown> | undefined;
      if (!res.ok || !data || !item) {
        setCorrectionError({
          message:
            typeof data?.error === "string" && data.error
              ? data.error
              : "The AI provider could not correct that entry right now. Your correction has been kept — please retry.",
          partialManual:
            data?.partialManual && typeof data.partialManual === "object"
              ? (data.partialManual as Record<string, unknown>)
              : null,
        });
        return;
      }
      setPreview({
        mode: "correction",
        items: [toPreviewItem(item)],
        searchStatus: typeof data.searchStatus === "string" ? data.searchStatus : "ai-only",
        providerUsed: typeof data.providerUsed === "string" ? data.providerUsed : undefined,
        fallbackUsed: data.fallbackUsed === true,
        originalEntryId: entry.id,
        originalKcal: entry.kcal,
      });
      setCorrectingEntry(null);
    } catch {
      setCorrectionError({
        message:
          "Could not reach the AI provider. Your correction has been kept — please retry.",
        partialManual: null,
      });
    }
  }

  function startCorrection(entry: DayView["entries"][number]) {
    setCorrectingEntry(entry);
    setCorrectionText("");
    setCorrectionForce(false);
    setCorrectionError(null);
    setPreview(null);
  }

  function enterManually() {
    setManualPrefill({
      nonce: Date.now(),
      values: estimateError?.partialManual ?? {},
    });
    document.getElementById("manual-entry")?.scrollIntoView({ behavior: "smooth" });
  }

  function updatePreviewItem(index: number, patch: Partial<PreviewItem>) {
    setPreview((prev) =>
      prev
        ? { ...prev, items: prev.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) }
        : prev,
    );
  }

  function removePreviewItem(index: number) {
    setPreview((prev) => {
      if (!prev) return prev;
      const items = prev.items.filter((_, i) => i !== index);
      return items.length > 0 ? { ...prev, items } : null;
    });
  }

  async function confirmPreview() {
    if (!preview) return;
    const items = preview.items
      .filter((it) => it.name.trim())
      .map(fromPreviewItem);
    if (items.length === 0) {
      setError("Preview needs at least one named item before saving.");
      return;
    }
    try {
      if (preview.mode === "estimate") {
        await confirmAiEntries(date, items);
      } else if (preview.originalEntryId) {
        await confirmEntryCorrection(preview.originalEntryId, items[0]);
      }
    } catch {
      setError("Could not save the confirmed item. Nothing was changed — please try again.");
      return;
    }
    setPreview(null);
    setMealText("");
    setCorrectionText("");
    setCorrectingEntry(null);
    await refresh();
  }

  if (!day) {
    return <main style={{ padding: 16 }}>{error ?? "Loading…"}</main>;
  }

  const target = day.target;
  const percent = target.kcal > 0 ? (totals.kcal / target.kcal) * 100 : 0;
  const colour = calorieColour(percent, target.kind);
  const overKcal = totals.kcal - target.kcal;
  const heroClass =
    colour === "red" ? "hero-red" : colour === "amber" ? "hero-amber" : "hero-neutral";

  // Group contiguous entries sharing a groupId into bordered cards (AC-17).
  const rows: Array<
    | { type: "single"; entry: DayView["entries"][number] }
    | { type: "group"; groupId: string; entries: DayView["entries"] }
  > = [];
  for (const e of day.entries) {
    if (e.groupId) {
      const last = rows[rows.length - 1];
      if (last?.type === "group" && last.groupId === e.groupId) last.entries.push(e);
      else rows.push({ type: "group", groupId: e.groupId, entries: [e] });
    } else {
      rows.push({ type: "single", entry: e });
    }
  }

  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "16px 16px 200px" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1 style={{ fontSize: 20, margin: 0 }}>Calorie Tracker</h1>
        <form action={logout}>
          <button type="submit" style={{ padding: "8px 14px", borderRadius: 999, border: "1px solid var(--border)", background: "var(--card)", color: "var(--fg)" }}>
            Log out
          </button>
        </form>
      </header>

      {error ? (
        <p role="alert" style={{ color: "#cf222e" }}>{error}</p>
      ) : null}

      {/* Date navigation (AC-24) */}
      <nav style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 16 }} aria-label="Day navigation">
        <button onClick={() => { const d = shiftLocalDate(date, -1); setDate(d); void load(d); }}>← Prev</button>
        <strong suppressHydrationWarning>{date}</strong>
        <button onClick={() => { const d = shiftLocalDate(date, 1); setDate(d); void load(d); }}>Next →</button>
        <button onClick={() => { const t = todayKey(); setDate(t); void load(t); }}>Today</button>
      </nav>

      {/* Hero + macros (AC-6, AC-7) */}
      <section className={`card ${heroClass}`} style={{ padding: 20, marginTop: 16, textAlign: "center" }}>
        <div style={{ fontSize: 40, fontWeight: 700 }}>
          {r0(totals.kcal)} <span className="muted" style={{ fontSize: 20 }}>/ {r0(target.kcal)} kcal</span>
        </div>
        {target.kind === "surplus" && overKcal > 0 ? (
          <div>+{r0(overKcal)} over bulking target</div>
        ) : null}
        {target.kind === "limit" && overKcal > 0 ? (
          <div>{r0(overKcal)} kcal over goal</div>
        ) : null}
        <div style={{ display: "grid", gap: 10, marginTop: 16, textAlign: "left" }}>
          <MacroBar label="Protein" value={totals.proteinG} goal={target.proteinG} />
          <MacroBar label="Carbs" value={totals.carbsG} goal={target.carbsG} />
          <MacroBar label="Fat" value={totals.fatG} goal={target.fatG} />
        </div>
      </section>

      {/* AI failure banner (AC-34): input/toggle preserved, Retry/manual options */}
      {estimateError ? (
        <section className="card" style={{ padding: 16, marginTop: 16 }}>
          <p role="alert" style={{ color: "#cf222e", marginTop: 0 }}>{estimateError.message}</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" onClick={() => void callEstimate()}>Retry</button>
            <button type="button" onClick={enterManually}>Enter manually</button>
          </div>
        </section>
      ) : null}

      {/* Preview & Confirm (AC-14): nothing is saved until Confirm */}
      {preview ? (
        <PreviewConfirmPanel
          preview={preview}
          onChangeItem={updatePreviewItem}
          onRemoveItem={removePreviewItem}
          onCancel={() => { setPreview(null); setCorrectingEntry(null); }}
          onConfirm={() => void confirmPreview()}
        />
      ) : null}

      {/* Day list (AC-17) */}
      <section style={{ marginTop: 16, display: "grid", gap: 10 }} aria-label="Entries for the day">
        {rows.length === 0 ? (
          <p className="muted">No entries for this day yet. Use Manual entry below.</p>
        ) : null}
        {rows.map((row) =>
          row.type === "single" ? (
            <EntryRow
              key={row.entry.id}
              entry={row.entry}
              onChanged={refresh}
              onDelete={() => void onDelete(row.entry.id)}
              onCorrect={() => startCorrection(row.entry)}
            />
          ) : (
            <div key={row.groupId} className="card" style={{ padding: 12 }}>
              <div className="muted" style={{ fontSize: 13 }}>
                {new Date(row.entries[0].createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                {" · "}
                {r0(row.entries.reduce((s, e) => s + e.kcal, 0))} kcal · P{" "}
                {r1(row.entries.reduce((s, e) => s + e.proteinG, 0))}g · C{" "}
                {r1(row.entries.reduce((s, e) => s + e.carbsG, 0))}g · F{" "}
                {r1(row.entries.reduce((s, e) => s + e.fatG, 0))}g
              </div>
              {row.entries.map((e) => (
                <EntryRow key={e.id} entry={e} onChanged={refresh} onDelete={() => void onDelete(e.id)} onCorrect={() => startCorrection(e)} nested />
              ))}
            </div>
          )
        )}
      </section>

      {undoId ? (
        <div role="status" className="card" style={{ position: "fixed", left: 16, right: 16, bottom: 96, padding: 12, display: "flex", justifyContent: "space-between", alignItems: "center", zIndex: 20 }}>
          <span>Entry deleted.</span>
          <button onClick={() => void onUndo(undoId)}>Undo</button>
        </div>
      ) : null}

      {/* Natural-language correction prompt (AC-20, P2-T7) */}
      {correctingEntry ? (
        <section className="card" style={{ padding: 16, marginTop: 16 }} aria-label="Correct entry with AI">
          <h2 style={{ marginTop: 0, fontSize: 17 }}>Correct with AI</h2>
          <p className="muted" style={{ fontSize: 13 }}>
            Correcting: {correctingEntry.name} ({r0(correctingEntry.kcal)} kcal)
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
            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14 }}>
              <input
                type="checkbox"
                checked={correctionForce}
                onChange={(e) => setCorrectionForce(e.target.checked)}
              />{" "}
              Force web search
            </label>
            {correctionError ? (
              <>
                <p role="alert" style={{ color: "#cf222e", margin: 0 }}>{correctionError.message}</p>
                <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                  Your correction text is kept above. Retry, or use Edit on the entry to change it manually.
                </p>
              </>
            ) : null}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={() => void callCorrect()}>Correct</button>
              {correctionError ? (
                <button type="button" onClick={() => void callCorrect()}>Retry</button>
              ) : null}
              <button type="button" onClick={() => { setCorrectingEntry(null); setCorrectionError(null); }}>
                Cancel
              </button>
            </div>
          </div>
        </section>
      ) : null}

      <ManualEntryForm
        key={manualPrefill ? manualPrefill.nonce : "manual-base"}
        date={date}
        onSaved={refresh}
        prefill={manualPrefill}
      />
      <TdeeCalculator
        onSetGoal={async (goal) => {
          await applyGoal(date, goal);
          await refresh();
        }}
        onOverride={async (g) => {
          await overrideGoal(g, date);
          await refresh();
        }}
      />
      <SettingsPanel day={day} onSaved={refresh} />

      {/* Bottom thumb-zone input bar (AC-8): text composer + Force web
          search toggle; Photo/Barcode/Voice remain labelled for Phase 3 */}
      <div
        style={{
          position: "fixed", left: 0, right: 0, bottom: 0, padding: "10px 12px calc(10px + env(safe-area-inset-bottom))",
          background: "var(--bg)", borderTop: "1px solid var(--border)", display: "grid", gap: 8, zIndex: 10,
        }}
      >
        <div style={{ display: "flex", gap: 8, alignItems: "end" }}>
          <label style={{ flex: 1, display: "grid", gap: 4, fontSize: 13 }}>
            Meal description
            <textarea
              rows={2}
              value={mealText}
              onChange={(e) => setMealText(e.target.value)}
              placeholder="e.g. 200g chicken breast and a bowl of white rice"
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </label>
          <button
            type="button"
            onClick={() => void callEstimate()}
            style={{ padding: "12px 18px", borderRadius: 999, border: 0, background: "#2da44e", color: "#fff", fontWeight: 600 }}
          >
            Estimate
          </button>
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "space-around", alignItems: "center", flexWrap: "wrap" }}>
          <a href="#manual-entry" style={{ padding: "10px 16px", borderRadius: 999, background: "#2da44e", color: "#fff", textDecoration: "none", fontWeight: 600 }}>
            Manual
          </a>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input
              type="checkbox"
              checked={forceWebSearch}
              onChange={(e) => setForceWebSearch(e.target.checked)}
            />{" "}
            Force web search
          </label>
          <button disabled title="Photo logging arrives in Phase 3">Photo</button>
          <button disabled title="Barcode scanning arrives in Phase 3">Barcode</button>
          <button disabled title="Voice input arrives in Phase 3">Voice</button>
        </div>
      </div>
    </main>
  );
}

function PreviewConfirmPanel({
  preview,
  onChangeItem,
  onRemoveItem,
  onCancel,
  onConfirm,
}: {
  preview: PreviewState;
  onChangeItem: (index: number, patch: Partial<PreviewItem>) => void;
  onRemoveItem: (index: number) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const totals = preview.items.reduce(
    (acc, it) => ({
      kcal: acc.kcal + Number(it.kcal || 0),
      proteinG: acc.proteinG + Number(it.proteinG || 0),
      carbsG: acc.carbsG + Number(it.carbsG || 0),
      fatG: acc.fatG + Number(it.fatG || 0),
    }),
    { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
  );
  const field = (label: string, el: React.ReactNode) => (
    <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
      {label}
      {el}
    </label>
  );

  return (
    <section className="card" style={{ padding: 16, marginTop: 16 }} aria-label="Preview and confirm AI estimate">
      <h2 style={{ marginTop: 0, fontSize: 17 }}>Preview &amp; Confirm</h2>
      <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
        Search: {searchBadgeText(preview.searchStatus)}
        {preview.providerUsed ? ` · provider: ${preview.providerUsed}` : ""}
      </p>
      {preview.fallbackUsed ? (
        <p>Fallback provider used for this estimate.</p>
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
            <button type="button" onClick={() => onRemoveItem(i)}>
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
        <button type="button" onClick={onCancel}>Cancel</button>
        <button
          type="button"
          onClick={onConfirm}
          style={{ padding: "10px 18px", borderRadius: 999, border: 0, background: "#2da44e", color: "#fff", fontWeight: 600 }}
        >
          Confirm &amp; Save
        </button>
      </div>
    </section>
  );
}

function MacroBar({ label, value, goal }: { label: string; value: number; goal: number }) {
  const pct = goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
        <span>{label}</span>
        <span>{r1(value)}g / {r1(goal)}g</span>
      </div>
      <div className="macro-bar-bg">
        <div className="macro-bar-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

type Entry = DayView["entries"][number];

function EntryRow({
  entry,
  onChanged,
  onDelete,
  onCorrect,
  nested,
}: {
  entry: Entry;
  onChanged: () => Promise<void>;
  onDelete: () => void;
  onCorrect?: () => void;
  nested?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [gramsDraft, setGramsDraft] = useState<{ forGrams: number | null; value: string } | null>(null);
  const [editGrams, setEditGrams] = useState<string>(entry.grams ? String(entry.grams) : "");
  const [name, setName] = useState(entry.name);
  const [kcal, setKcal] = useState(String(entry.kcal));
  const [proteinG, setProteinG] = useState(String(entry.proteinG));
  const [carbsG, setCarbsG] = useState(String(entry.carbsG));
  const [fatG, setFatG] = useState(String(entry.fatG));

  // Derive inline scale input from the latest entry.grams unless the user is
  // actively editing the current value, so in-place AI corrections or scaling
  // never leave stale pre-update grams in the input (AC-18 / P2-AC-8).
  const scaleGrams =
    gramsDraft && gramsDraft.forGrams === entry.grams
      ? gramsDraft.value
      : entry.grams
        ? String(entry.grams)
        : "";

  function openEdit() {
    setName(entry.name);
    setKcal(String(entry.kcal));
    setProteinG(String(entry.proteinG));
    setCarbsG(String(entry.carbsG));
    setFatG(String(entry.fatG));
    setEditGrams(entry.grams ? String(entry.grams) : "");
    setEditing(true);
  }

  async function saveEdit() {
    await editEntry(entry.id, {
      name,
      kcal: Number(kcal),
      proteinG: Number(proteinG),
      carbsG: Number(carbsG),
      fatG: Number(fatG),
      grams: entry.grams ? Number(editGrams || entry.grams) : entry.grams,
      quantity: entry.quantity,
      unit: entry.unit,
    });
    setGramsDraft(null);
    setEditing(false);
    await onChanged();
  }

  const body = (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <strong>{entry.name}</strong>
        <span>
          {r0(entry.kcal)} kcal · P {r1(entry.proteinG)}g · C {r1(entry.carbsG)}g · F {r1(entry.fatG)}g
        </span>
      </div>
      <div className="muted" style={{ fontSize: 13 }}>
        {entry.grams ? `${entry.grams}g · ` : entry.quantity ? `${entry.quantity} ${entry.unit ?? ""} · ` : ""}
        {new Date(entry.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        {entry.assumptionNote ? ` · ${entry.assumptionNote}` : ""}
      </div>
      {editing ? (
        <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
          <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <div style={{ display: "flex", gap: 6 }}>
            <input aria-label="Calories kcal" type="number" value={kcal} onChange={(e) => setKcal(e.target.value)} />
            <input aria-label="Protein g" type="number" value={proteinG} onChange={(e) => setProteinG(e.target.value)} />
            <input aria-label="Carbs g" type="number" value={carbsG} onChange={(e) => setCarbsG(e.target.value)} />
            <input aria-label="Fat g" type="number" value={fatG} onChange={(e) => setFatG(e.target.value)} />
          </div>
          {entry.grams ? (
            <input aria-label="Grams" type="number" value={editGrams} onChange={(e) => setEditGrams(e.target.value)} />
          ) : null}
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={() => void saveEdit()}>Save</button>
            <button onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button onClick={openEdit}>Edit</button>
          {onCorrect ? (
            <button type="button" onClick={onCorrect}>Correct with AI</button>
          ) : null}
          {entry.grams ? (
            <span style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <input
                aria-label={`New grams for ${entry.name}`}
                type="number"
                value={scaleGrams}
                onChange={(e) => setGramsDraft({ forGrams: entry.grams, value: e.target.value })}
                style={{ width: 80 }}
              />
              g
              <button
                onClick={async () => {
                  await scaleEntryByGrams(entry.id, Number(scaleGrams));
                  setGramsDraft(null);
                  await onChanged();
                }}
              >
                Scale
              </button>
            </span>
          ) : (
            <span style={{ display: "flex", gap: 4 }}>
              {[0.5, 1.5, 2].map((m) => (
                <button
                  key={m}
                  onClick={async () => {
                    await scaleEntryByMultiplier(entry.id, m);
                    await onChanged();
                  }}
                >
                  {m}×
                </button>
              ))}
            </span>
          )}
          <button onClick={onDelete}>Delete</button>
        </div>
      )}
    </>
  );

  return nested ? (
    <div style={{ padding: "8px 0", borderTop: "1px solid var(--border)" }}>{body}</div>
  ) : (
    <div className="card" style={{ padding: 12 }}>{body}</div>
  );
}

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

function ManualEntryForm({
  date,
  onSaved,
  prefill,
}: {
  date: string;
  onSaved: () => Promise<void>;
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

  function setItem(i: number, patch: Partial<ManualItem>) {
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const filled = items.filter((it) => it.name.trim() || it.kcal);
    if (filled.length === 0 || filled.some((it) => !it.name.trim() || !(Number(it.kcal) >= 0))) {
      setError("Each item needs a name and calories.");
      return;
    }
    const inputs = filled.map((it) => ({
      localDate: date,
      name: it.name.trim(),
      kcal: Number(it.kcal),
      proteinG: Number(it.proteinG || 0),
      carbsG: Number(it.carbsG || 0),
      fatG: Number(it.fatG || 0),
      grams: it.grams ? Number(it.grams) : null,
      quantity: it.quantity ? Number(it.quantity) : null,
      unit: it.unit || null,
      groupId: null,
    }));
    // >1 item in one submission creates a grouped card (AC-17).
    if (inputs.length > 1) await addManualEntries(inputs);
    else await addManualEntry(inputs[0]);
    setItems([blankItem()]);
    await onSaved();
  }

  const field = (label: string, el: React.ReactNode) => (
    <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
      {label}
      {el}
    </label>
  );

  return (
    <section id="manual-entry" className="card" style={{ padding: 16, marginTop: 16 }}>
      <h2 style={{ marginTop: 0, fontSize: 17 }}>Manual entry</h2>
      <p className="muted" style={{ fontSize: 13 }} suppressHydrationWarning>
        Saves to {date}. Grams XOR quantity+unit. Add another item to log a
        multi-item submission as one grouped card.
      </p>
      <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        {items.map((it, i) => (
          <div key={i} style={{ display: "grid", gap: 8, borderTop: i > 0 ? "1px solid var(--border)" : undefined, paddingTop: i > 0 ? 10 : 0 }}>
            {field(
              i === 0 ? "Name" : `Item ${i + 1} name`,
              <input value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} required={i === 0} />
            )}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {field(i === 0 ? "Calories (kcal)" : `Item ${i + 1} calories (kcal)`, <input type="number" step="any" min="0" value={it.kcal} onChange={(e) => setItem(i, { kcal: e.target.value })} required={i === 0} />)}
              {field(i === 0 ? "Protein (g)" : `Item ${i + 1} protein (g)`, <input type="number" step="any" min="0" value={it.proteinG} onChange={(e) => setItem(i, { proteinG: e.target.value })} />)}
              {field(i === 0 ? "Carbs (g)" : `Item ${i + 1} carbs (g)`, <input type="number" step="any" min="0" value={it.carbsG} onChange={(e) => setItem(i, { carbsG: e.target.value })} />)}
              {field(i === 0 ? "Fat (g)" : `Item ${i + 1} fat (g)`, <input type="number" step="any" min="0" value={it.fatG} onChange={(e) => setItem(i, { fatG: e.target.value })} />)}
              {field(i === 0 ? "Grams (optional)" : `Item ${i + 1} grams (optional)`, <input type="number" step="any" min="0" value={it.grams} onChange={(e) => setItem(i, { grams: e.target.value })} />)}
              {i === 0 ? field("Quantity (optional)", <input type="number" step="any" min="0" value={it.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} />) : null}
              {i === 0 ? field("Unit (e.g. egg)", <input value={it.unit} onChange={(e) => setItem(i, { unit: e.target.value })} />) : null}
            </div>
            {items.length > 1 ? (
              <button type="button" onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== i))}>
                Remove item {i + 1}
              </button>
            ) : null}
          </div>
        ))}
        <button type="button" onClick={() => setItems((prev) => [...prev, blankItem()])}>
          Add another item
        </button>
        {error ? <p role="alert" style={{ color: "#cf222e" }}>{error}</p> : null}
        <button type="submit" style={{ padding: "12px", borderRadius: 999, border: 0, background: "#2da44e", color: "#fff", fontWeight: 600 }}>
          Add entry
        </button>
      </form>
    </section>
  );
}


function TdeeCalculator({
  onSetGoal,
  onOverride,
}: {
  onSetGoal: (g: { kcal: number; proteinG: number; carbsG: number; fatG: number; kind: "limit" | "surplus" }) => Promise<void>;
  onOverride: (g: { kcal: number; proteinG: number; carbsG: number; fatG: number }) => Promise<void>;
}) {
  const [gender, setGender] = useState<"male" | "female">("male");
  const [ageYears, setAgeYears] = useState("30");
  const [weightKg, setWeightKg] = useState("80");
  const [heightCm, setHeightCm] = useState("180");
  const [multiplier, setMultiplier] = useState("1.55");
  const [bodyFat, setBodyFat] = useState("");
  const [customOffset, setCustomOffset] = useState("");
  const [result, setResult] = useState<TdeeResult | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ovKcal, setOvKcal] = useState("");
  const [ovP, setOvP] = useState("");
  const [ovC, setOvC] = useState("");
  const [ovF, setOvF] = useState("");

  function compute() {
    setCalcError(null);
    try {
      setResult(
        calculateTdee({
          gender,
          ageYears: Number(ageYears),
          weightKg: Number(weightKg),
          heightCm: Number(heightCm),
          activityMultiplier: Number(multiplier),
          bodyFatPercent: bodyFat ? Number(bodyFat) : undefined,
        })
      );
    } catch (err) {
      setResult(null);
      setCalcError(err instanceof Error ? err.message : "Check the inputs.");
    }
  }

  async function setGoal(sel: Parameters<typeof goalFromSelection>[1]) {
    if (!result) return;
    await onSetGoal(goalFromSelection(result, sel));
    setNotice("Daily goal updated for the viewed date.");
  }

  const sel = { width: "100%", padding: "8px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--fg)" };
  const inp = sel;

  return (
    <section className="card" style={{ padding: 16, marginTop: 16 }}>
      <h2 style={{ marginTop: 0, fontSize: 17 }}>TDEE calculator (metric)</h2>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <label>Gender
          <select style={sel} value={gender} onChange={(e) => setGender(e.target.value as "male" | "female")}>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
        </label>
        <label>Age (years)<input style={inp} type="number" value={ageYears} onChange={(e) => setAgeYears(e.target.value)} /></label>
        <label>Weight (kg)<input style={inp} type="number" step="any" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} /></label>
        <label>Height (cm)<input style={inp} type="number" step="any" value={heightCm} onChange={(e) => setHeightCm(e.target.value)} /></label>
        <label>Activity
          <select style={sel} value={multiplier} onChange={(e) => setMultiplier(e.target.value)}>
            {ACTIVITY_LEVELS.map((a) => (
              <option key={a.key} value={a.multiplier}>{a.label} ({a.multiplier})</option>
            ))}
          </select>
        </label>
        <label>Body fat % (optional)<input style={inp} type="number" step="any" value={bodyFat} onChange={(e) => setBodyFat(e.target.value)} /></label>
      </div>
      <button onClick={compute} style={{ marginTop: 12, padding: "10px 18px", borderRadius: 999, border: 0, background: "#2da44e", color: "#fff", fontWeight: 600 }}>
        Calculate
      </button>
      {calcError ? <p role="alert" style={{ color: "#cf222e" }}>{calcError}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {result ? (
        <div style={{ marginTop: 16, display: "grid", gap: 12 }}>
          <div>BMR {r0(result.bmr)} kcal · Maintenance {r0(result.tabs.maintenance.kcal)} kcal/day ({r0(result.weeklyMaintenanceKcal)}/week)</div>
          <div className="muted" style={{ fontSize: 13 }}>
            Sedentary {r0(result.tdeeByActivity.sedentary)} · Light {r0(result.tdeeByActivity.light)} · Moderate {r0(result.tdeeByActivity.moderate)} · Heavy {r0(result.tdeeByActivity.heavy)} · Athlete {r0(result.tdeeByActivity.athlete)}
          </div>
          <div>BMI {r1(result.bmi.value)} ({result.bmi.classification})</div>
          <div className="muted" style={{ fontSize: 13 }}>
            Ideal weight — Hamwi {r1(result.idealWeightKg.hamwi)}kg · Devine {r1(result.idealWeightKg.devine)}kg · Robinson {r1(result.idealWeightKg.robinson)}kg · Miller {r1(result.idealWeightKg.miller)}kg · Max muscular potential (Berkhan, weight at 5% body fat) {r1(result.maxMuscularPotentialKg)}kg
          </div>
          {(["maintenance", "cutting", "bulking"] as const).map((tab) => (
            <div key={tab} className="card" style={{ padding: 12 }}>
              <strong style={{ textTransform: "capitalize" }}>{tab}</strong> — {r0(result.tabs[tab].kcal)} kcal
              {(["moderateCarb", "lowerCarb", "higherCarb"] as const).map((split) => {
                const s = result.tabs[tab].splits[split];
                const label = split === "moderateCarb" ? "Moderate Carb 30/35/35" : split === "lowerCarb" ? "Lower Carb 40/40/20" : "Higher Carb 30/20/50";
                return (
                  <div key={split} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
                    <span style={{ fontSize: 14 }}>{label}: P {r1(s.proteinG)}g · C {r1(s.carbsG)}g · F {r1(s.fatG)}g</span>
                    <button onClick={() => void setGoal({ tab, split })}>Set as my daily goal</button>
                  </div>
                );
              })}
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, alignItems: "end" }}>
            <label>Custom offset (kcal)
              <input style={inp} type="number" value={customOffset} onChange={(e) => setCustomOffset(e.target.value)} />
            </label>
            <button onClick={() => void setGoal({ customOffsetKcal: Number(customOffset || 0) })}>Set custom goal</button>
          </div>
        </div>
      ) : null}

      <h3 style={{ fontSize: 15 }}>Manual target override</h3>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <label>Calories (kcal)<input style={inp} type="number" value={ovKcal} onChange={(e) => setOvKcal(e.target.value)} /></label>
        <label>Protein (g)<input style={inp} type="number" value={ovP} onChange={(e) => setOvP(e.target.value)} /></label>
        <label>Carbs (g)<input style={inp} type="number" value={ovC} onChange={(e) => setOvC(e.target.value)} /></label>
        <label>Fat (g)<input style={inp} type="number" value={ovF} onChange={(e) => setOvF(e.target.value)} /></label>
      </div>
      <button
        style={{ marginTop: 10 }}
        onClick={async () => {
          await onOverride({ kcal: Number(ovKcal), proteinG: Number(ovP), carbsG: Number(ovC), fatG: Number(ovF) });
          setNotice("Manual override saved (applies as the viewed date's limit goal).");
        }}
      >
        Save override
      </button>
    </section>
  );
}

function SettingsPanel({ day, onSaved }: { day: DayView; onSaved: () => Promise<void> }) {
  const router = useRouter();
  const defaults = day.settings.foodDefaults;
  const [meatVeg, setMeatVeg] = useState(defaults.meatVegDefault);
  const [rice, setRice] = useState(defaults.riceDefault);
  const [extra, setExtra] = useState(defaults.extraRules);
  const [theme, setTheme] = useState(day.settings.theme);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const aiSettings = day.settings.aiSettings ?? {
    primaryProvider: null,
    opencodeGoModel: "",
    openrouterModel: "",
  };
  const aiSummary = day.aiConfigSummary;
  const [aiProvider, setAiProvider] = useState<"opencode_go" | "openrouter">(
    aiSettings.primaryProvider ?? aiSummary?.primaryProvider ?? "opencode_go",
  );
  const [opencodeGoModel, setOpencodeGoModel] = useState(aiSettings.opencodeGoModel);
  const [openrouterModel, setOpenrouterModel] = useState(aiSettings.openrouterModel);
  const [aiSavedMsg, setAiSavedMsg] = useState<string | null>(null);

  const sel = { width: "100%", padding: "8px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--fg)" };

  return (
    <section className="card" style={{ padding: 16, marginTop: 16 }}>
      <h2 style={{ marginTop: 0, fontSize: 17 }}>Settings</h2>

      <h3 style={{ fontSize: 15 }}>My Food Defaults</h3>
      <p className="muted" style={{ fontSize: 13 }}>
        Region: Australia. Actively used by AI estimation and correction prompts in Phase 2.
      </p>
      <div style={{ display: "grid", gap: 8 }}>
        <label>Meat &amp; vegetables measured
          <select style={sel} value={meatVeg} onChange={(e) => setMeatVeg(e.target.value as "raw" | "cooked")}>
            <option value="raw">Raw (default)</option>
            <option value="cooked">Cooked</option>
          </select>
        </label>
        <label>Jasmine white rice measured
          <select style={sel} value={rice} onChange={(e) => setRice(e.target.value as "cooked" | "raw")}>
            <option value="cooked">Cooked (default)</option>
            <option value="raw">Raw</option>
          </select>
        </label>
        <label>Extra personal rules
          <textarea style={sel} rows={3} value={extra} onChange={(e) => setExtra(e.target.value)} />
        </label>
      </div>

      <h3 style={{ fontSize: 15 }}>AI provider</h3>
      <p className="muted" style={{ fontSize: 13 }}>
        Choose the primary AI provider and optional model overrides. API keys stay
        server-side in environment variables and are never shown here.
      </p>
      <div style={{ display: "grid", gap: 8 }}>
        <label>
          Primary AI provider
          <select
            style={sel}
            value={aiProvider}
            onChange={(e) => setAiProvider(e.target.value as "opencode_go" | "openrouter")}
          >
            <option value="opencode_go">OpenCode Go (primary)</option>
            <option value="openrouter">OpenRouter (primary)</option>
          </select>
        </label>
        <label>
          OpenCode Go model
          <input style={sel} value={opencodeGoModel} onChange={(e) => setOpencodeGoModel(e.target.value)} />
        </label>
        <label>
          OpenRouter model
          <input style={sel} value={openrouterModel} onChange={(e) => setOpenrouterModel(e.target.value)} />
        </label>
        {aiSummary ? (
          <p className="muted" style={{ fontSize: 12, margin: 0 }}>
            Effective AI models — primary: {aiSummary.primary.provider} ({aiSummary.primary.model}); fallback:{" "}
            {aiSummary.fallback.provider} ({aiSummary.fallback.model})
            {aiSummary.primary.configured ? " · primary configured" : " · primary not configured"}
            {aiSummary.fallback.configured ? " · fallback configured" : " · fallback not configured"}.
          </p>
        ) : null}
        <button
          onClick={async () => {
            await saveAiSettings({
              primaryProvider: aiProvider,
              opencodeGoModel,
              openrouterModel,
            });
            setAiSavedMsg("AI settings saved.");
            await onSaved();
          }}
        >
          Save AI settings
        </button>
        {aiSavedMsg ? <p role="status">{aiSavedMsg}</p> : null}
      </div>

      <h3 style={{ fontSize: 15 }}>Theme</h3>
      <select
        aria-label="Theme"
        style={sel}
        value={theme}
        onChange={async (e) => {
          const t = e.target.value as "system" | "light" | "dark";
          setTheme(t);
          applyThemeSetting(t);
          await saveTheme(t);
        }}
      >
        <option value="system">System (AMOLED true-black in dark)</option>
        <option value="light">Light</option>
        <option value="dark">Dark (AMOLED true-black)</option>
      </select>

      <h3 style={{ fontSize: 15 }}>Change passcode</h3>
      <div style={{ display: "grid", gap: 8 }}>
        <input type="password" placeholder="Current passcode" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} autoComplete="current-password" />
        <input type="password" placeholder="New passcode (6+ characters)" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" />
        {pwMsg ? <p role="status">{pwMsg}</p> : null}
        <button
          onClick={async () => {
            const res = await changePasscode(currentPw, newPw);
            setPwMsg(res.ok ? "Passcode changed. Sign in again with the new passcode." : res.error ?? "Could not change passcode.");
            if (res.ok) {
              setCurrentPw(""); setNewPw("");
              // Server revoked all sessions including this one.
              router.push("/login");
              router.refresh();
            }
          }}
        >
          Change passcode
        </button>
      </div>

      <button
        style={{ marginTop: 16, padding: "10px 18px", borderRadius: 999, border: 0, background: "#2da44e", color: "#fff", fontWeight: 600 }}
        onClick={async () => {
          await saveFoodDefaults({ meatVegDefault: meatVeg, riceDefault: rice, extraRules: extra });
          setSavedMsg("Settings saved.");
          await onSaved();
        }}
      >
        Save settings
      </button>
      {savedMsg ? <p role="status">{savedMsg}</p> : null}

      <p className="muted" style={{ fontSize: 12, marginTop: 16 }}>
        AI provider keys are configured server-side via environment variables; the
        switcher above stores only non-secret provider/model overrides. Voice
        transcription arrives in Phase 3.
      </p>
    </section>
  );
}
