"use client";

import { logout } from "./actions";
import type { DayView } from "./actions";
import { calorieColour } from "@/lib/colour";
import { shiftLocalDate } from "@/lib/dates";
import { r0, r1, todayKey } from "./dashboard-shared";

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

// Phase 10: header, date navigation and hero/macro summary are client-loaded
// (with a server-rendered summary fallback) to keep the initial dashboard
// bundle small while preserving SSR text for the first HTML response (P7-AC-1).
export default function DashboardTop({
  date,
  target,
  totals,
  onNavigate,
}: {
  date: string;
  target: DayView["target"];
  totals: { kcal: number; proteinG: number; carbsG: number; fatG: number };
  onNavigate: (date: string) => void;
}) {
  const percent = target.kcal > 0 ? (totals.kcal / target.kcal) * 100 : 0;
  const colour = calorieColour(percent, target.kind);
  const overKcal = totals.kcal - target.kcal;
  const heroClass =
    colour === "red" ? "hero-red" : colour === "amber" ? "hero-amber" : "hero-neutral";
  return (
    <>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <h1 style={{ fontSize: 20, margin: 0 }}>Calorie Tracker</h1>
        <form action={logout}>
          <button type="submit" className="btn btn-secondary">
            Log out
          </button>
        </form>
      </header>

      {/* Date navigation (AC-24) */}
      <nav style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 16 }} aria-label="Day navigation">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onNavigate(shiftLocalDate(date, -1))}
        >← Prev</button>
        <strong suppressHydrationWarning>{date}</strong>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onNavigate(shiftLocalDate(date, 1))}
        >Next →</button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onNavigate(todayKey())}
        >Today</button>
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
    </>
  );
}
