"use client";

import { lazy, memo, Suspense, useState } from "react";
import type { DailyGoal, GoalSelection, TdeeProfile } from "@/lib/tdee";

const TdeeCalculatorBody = lazy(() =>
  import("./TdeeCalculatorBody"),
);

// Phase 10 (P10-AC-4): memoized TDEE calculator section. The calculator form
// is code-split and loaded on demand when the collapsed section is opened.
export const TdeeCalculator = memo(function TdeeCalculator({
  onSetGoal,
  onOverride,
}: {
  onSetGoal: (
    g: DailyGoal,
    meta: { profile: TdeeProfile; selection: GoalSelection },
  ) => Promise<void>;
  onOverride: (g: { kcal: number; proteinG: number; carbsG: number; fatG: number }) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card section-panel">
      <h2 className="section-heading">
        <button
          type="button"
          className="btn btn-ghost disclosure-toggle"
          aria-expanded={open}
          aria-controls="tdee-panel"
          onClick={() => setOpen((value) => !value)}
        >
          TDEE calculator (metric)
        </button>
      </h2>
      <div id="tdee-panel" className="tdee-panel-body" hidden={!open}>
        {open ? (
          <Suspense fallback={null}>
            <TdeeCalculatorBody onSetGoal={onSetGoal} onOverride={onOverride} />
          </Suspense>
        ) : null}
      </div>
    </section>
  );
});
