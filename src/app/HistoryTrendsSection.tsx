"use client";

import { lazy, memo, Suspense, useState } from "react";
import type { DashboardSnapshot, TrendsData } from "@/lib/dashboard-data";

const HistoryTrendsBody = lazy(() =>
  import("./HistoryTrendsBody"),
);

interface WeightLogInput {
  localDate: string;
  weightKg: number;
  note: string | null;
  snapshotDate: string;
}

// Phase 10 (P10-AC-4): memoized History & Trends section. The heavy chart,
// weight-log and export panel is code-split and loaded on demand when the
// collapsed-by-default section is opened.
export const HistoryTrendsSection = memo(function HistoryTrendsSection({
  trends,
  error,
  localDate,
  onSnapshot,
  onLogWeight,
}: {
  trends: TrendsData | null;
  error: string | null;
  localDate: string;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
  onLogWeight: (input: WeightLogInput) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card section-panel">
      <h2 className="section-heading">
        <button
          type="button"
          className="btn btn-ghost disclosure-toggle"
          aria-expanded={open}
          aria-controls="history-trends-panel"
          onClick={() => setOpen((value) => !value)}
        >
          History &amp; Trends
        </button>
      </h2>
      <div id="history-trends-panel" className="history-panel-body" hidden={!open}>
        {open ? (
          <Suspense fallback={null}>
            <HistoryTrendsBody
              trends={trends}
              error={error}
              localDate={localDate}
              onSnapshot={onSnapshot}
              onLogWeight={onLogWeight}
            />
          </Suspense>
        ) : null}
      </div>
    </section>
  );
});
