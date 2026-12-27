"use client";

import { lazy, memo, Suspense, useState } from "react";
import type { DashboardSnapshot, DayView } from "@/lib/dashboard-data";

const SettingsPanelBody = lazy(() =>
  import("./SettingsPanelBody"),
);

// Phase 10 (P10-AC-4): memoized Settings section. The settings form bodies are
// code-split and loaded on demand when the collapsed section is opened.
export const SettingsPanel = memo(function SettingsPanel({
  day,
  localDate,
  onSnapshot,
}: {
  day: DayView;
  localDate: string;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card section-panel">
      <h2 className="section-heading">
        <button
          type="button"
          className="btn btn-ghost disclosure-toggle"
          aria-expanded={open}
          aria-controls="settings-panel"
          onClick={() => setOpen((value) => !value)}
        >
          Settings
        </button>
      </h2>
      <div id="settings-panel" className="settings-panel-body" hidden={!open}>
        {open ? (
          <Suspense fallback={null}>
            <SettingsPanelBody day={day} localDate={localDate} onSnapshot={onSnapshot} />
          </Suspense>
        ) : null}
      </div>
    </section>
  );
});
