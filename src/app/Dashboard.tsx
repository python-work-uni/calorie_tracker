"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  addManualEntries,
  addManualEntry,
  applyGoal,
  changePasscode,
  deleteEntry,
  editEntry,
  getDay,
  logout,
  overrideGoal,
  saveFoodDefaults,
  saveTheme,
  scaleEntryByGrams,
  scaleEntryByMultiplier,
  undoDeleteEntry,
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

export default function Dashboard() {
  const [date, setDate] = useState<string>(() => todayKey());
  const [day, setDay] = useState<DayView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undoId, setUndoId] = useState<string | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "16px 16px 120px" }}>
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
                <EntryRow key={e.id} entry={e} onChanged={refresh} onDelete={() => void onDelete(e.id)} nested />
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

      <ManualEntryForm date={date} onSaved={refresh} />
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

      {/* Bottom thumb-zone input bar (AC-8 shell; photo/barcode/voice/search arrive in Phases 2-3) */}
      <div
        style={{
          position: "fixed", left: 0, right: 0, bottom: 0, padding: "10px 12px calc(10px + env(safe-area-inset-bottom))",
          background: "var(--bg)", borderTop: "1px solid var(--border)", display: "flex", gap: 8, justifyContent: "space-around", zIndex: 10,
        }}
      >
        <a href="#manual-entry" style={{ padding: "10px 16px", borderRadius: 999, background: "#2da44e", color: "#fff", textDecoration: "none", fontWeight: 600 }}>
          Manual
        </a>
        <button disabled title="Text AI logging arrives in Phase 2">Text</button>
        <button disabled title="Photo logging arrives in Phase 3">Photo</button>
        <button disabled title="Barcode scanning arrives in Phase 3">Barcode</button>
        <button disabled title="Voice input arrives in Phase 3">Voice</button>
        <label title="Force web search arrives in Phase 2" style={{ opacity: 0.5 }}>
          <input type="checkbox" disabled /> Search
        </label>
      </div>
    </main>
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
  nested,
}: {
  entry: Entry;
  onChanged: () => Promise<void>;
  onDelete: () => void;
  nested?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [grams, setGrams] = useState<string>(entry.grams ? String(entry.grams) : "");
  const [name, setName] = useState(entry.name);
  const [kcal, setKcal] = useState(String(entry.kcal));
  const [proteinG, setProteinG] = useState(String(entry.proteinG));
  const [carbsG, setCarbsG] = useState(String(entry.carbsG));
  const [fatG, setFatG] = useState(String(entry.fatG));

  async function saveEdit() {
    await editEntry(entry.id, {
      name,
      kcal: Number(kcal),
      proteinG: Number(proteinG),
      carbsG: Number(carbsG),
      fatG: Number(fatG),
      grams: entry.grams ? Number(grams || entry.grams) : entry.grams,
      quantity: entry.quantity,
      unit: entry.unit,
    });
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
            <input aria-label="Grams" type="number" value={grams} onChange={(e) => setGrams(e.target.value)} />
          ) : null}
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={() => void saveEdit()}>Save</button>
            <button onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button onClick={() => setEditing(true)}>Edit</button>
          {entry.grams ? (
            <span style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <input
                aria-label={`New grams for ${entry.name}`}
                type="number"
                value={grams}
                onChange={(e) => setGrams(e.target.value)}
                style={{ width: 80 }}
              />
              g
              <button
                onClick={async () => {
                  await scaleEntryByGrams(entry.id, Number(grams));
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

function ManualEntryForm({ date, onSaved }: { date: string; onSaved: () => Promise<void> }) {
  const [items, setItems] = useState<ManualItem[]>([blankItem()]);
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

  const sel = { width: "100%", padding: "8px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--fg)" };

  return (
    <section className="card" style={{ padding: 16, marginTop: 16 }}>
      <h2 style={{ marginTop: 0, fontSize: 17 }}>Settings</h2>

      <h3 style={{ fontSize: 15 }}>My Food Defaults</h3>
      <p className="muted" style={{ fontSize: 13 }}>Region: Australia. Used by AI estimation from Phase 2.</p>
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
        AI models (server-configured): OpenCode Go deepseek-v4.1-flash primary, OpenRouter deepseek/deepseek-v4.1-flash-1214 fallback, transcription xiaomi/mimo-v2.6-flash. Switchable via environment variables; Settings switcher arrives in Phase 2.
      </p>
    </section>
  );
}
