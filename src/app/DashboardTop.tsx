"use client";

import { logout } from "./actions";
import type { DayView } from "./actions";
import { calorieColour } from "@/lib/colour";
import { shiftLocalDate } from "@/lib/dates";
import { r0, r1, todayKey } from "./dashboard-shared";

function IconChevronLeft() {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

function IconChevronRight() {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function MacroBar({ label, value, goal }: { label: string; value: number; goal: number }) {
  const pct = goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  return (
    <div className="macro-row">
      <div className="macro-head">
        <span className="macro-label">{label}</span>
        <span className="macro-value">{r1(value)}g / {r1(goal)}g</span>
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
// Hallmark (RYA-77): the pear daily plate ring anchors the hero beside the
// macro tracks; the streak board lives in EntriesSection right below entries
// so P9-AC-1's "entries directly after the hero" order is preserved.
export default function DashboardTop({
  date,
  target,
  totals,
  cardioKcalTotal,
  onNavigate,
}: {
  date: string;
  target: DayView["target"];
  totals: { kcal: number; proteinG: number; carbsG: number; fatG: number };
  cardioKcalTotal: number;
  onNavigate: (date: string) => void;
}) {
  const percent = target.kcal > 0 ? (totals.kcal / target.kcal) * 100 : 0;
  const colour = calorieColour(percent, target.kind);
  const overKcal = totals.kcal - target.kcal;
  const heroClass =
    colour === "red" ? "hero-red" : colour === "amber" ? "hero-amber" : "hero-neutral";
  const ringPct = Math.max(0, Math.min(100, percent));
  const statusText =
    target.kind === "surplus" && overKcal > 0
      ? `+${r0(overKcal)} over bulking target`
      : target.kind === "limit" && overKcal > 0
        ? `${r0(overKcal)} kcal over goal`
        : target.kind === "surplus"
          ? `${r0(Math.max(0, target.kcal - totals.kcal))} kcal to bulking target`
          : `${r0(Math.max(0, target.kcal - totals.kcal))} kcal left`;

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <h1 className="brand-title">Calorie Tracker</h1>
          </div>
          <form action={logout}>
            <button type="submit" className="btn btn-ghost btn-sm">
              Log out
            </button>
          </form>
        </div>
      </header>

      {/* Date navigation (AC-24) */}
      <nav className="datenav" aria-label="Day navigation">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onNavigate(shiftLocalDate(date, -1))}
        >
          <IconChevronLeft />
          Prev
        </button>
        <strong className="datenav-date" suppressHydrationWarning>{date}</strong>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onNavigate(shiftLocalDate(date, 1))}
        >
          Next
          <IconChevronRight />
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => onNavigate(todayKey())}
        >
          Today
        </button>
      </nav>

      {/* Hero + macros (AC-6, AC-7): the daily plate ring on the pear field */}
      <section className={`hero-panel ${heroClass}`} aria-label="Calorie summary">
        <div className="hero-main">
          <div
            className="calorie-ring"
            style={{ "--pct": ringPct } as React.CSSProperties}
            aria-hidden="true"
          >
            <div className="calorie-ring-core">
              <span className="hero-kcal">{r0(totals.kcal)}</span>
              <span className="hero-target">/ {r0(target.kcal)} kcal</span>
            </div>
          </div>
          <div className="hero-side">
            <span className="status-chip">{statusText}</span>
            <div className="macros">
              <MacroBar label="Protein" value={totals.proteinG} goal={target.proteinG} />
              <MacroBar label="Carbs" value={totals.carbsG} goal={target.carbsG} />
              <MacroBar label="Fat" value={totals.fatG} goal={target.fatG} />
            </div>
          </div>
        </div>
        {cardioKcalTotal > 0 ? (
          <div className="hero-cardio">
            <span>Burned: {r0(cardioKcalTotal)} kcal</span>
            <span>Net: {r0(totals.kcal - cardioKcalTotal)} kcal</span>
          </div>
        ) : null}
      </section>
    </>
  );
}
