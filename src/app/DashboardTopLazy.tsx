"use client";

import { lazy, Suspense, useSyncExternalStore } from "react";
import type { DayView } from "./actions";
import { r0, r1 } from "./dashboard-shared";

const DashboardTop = lazy(() =>
  import("./DashboardTop"),
);

export function DashboardTopLazy({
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
  const mounted = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  const fallback = (
    <>
      <header className="topbar top-fallback-header">
        <div className="topbar-inner">
          <div className="brand">
            <h1 className="brand-title top-fallback-title">Calorie Tracker</h1>
          </div>
        </div>
      </header>
      <section className="hero-panel hero-neutral top-fallback-hero">
        <div className="top-fallback-kcal">
          {r0(totals.kcal)} <span className="top-fallback-target">/ {r0(target.kcal)} kcal</span>
        </div>
        {cardioKcalTotal > 0 &&
          `Burned: ${r0(cardioKcalTotal)} kcal · Net: ${r0(totals.kcal - cardioKcalTotal)} kcal`}
        <div>Protein {r1(totals.proteinG)}g / {r1(target.proteinG)}g</div>
        <div>Carbs {r1(totals.carbsG)}g / {r1(target.carbsG)}g</div>
        <div>Fat {r1(totals.fatG)}g / {r1(target.fatG)}g</div>
      </section>
    </>
  );

  if (!mounted) return fallback;

  return (
    <Suspense fallback={fallback}>
      <DashboardTop
        date={date}
        target={target}
        totals={totals}
        cardioKcalTotal={cardioKcalTotal}
        onNavigate={onNavigate}
      />
    </Suspense>
  );
}
