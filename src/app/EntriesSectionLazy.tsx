"use client";

import { lazy, Suspense, useSyncExternalStore } from "react";
import type { DayView, FavoritesAndRecents } from "./actions";
import type { DashboardSnapshot } from "@/lib/dashboard-data";
import type { PendingRow } from "./EntriesSection";

const EntriesSection = lazy(() =>
  import("./EntriesSection"),
);

// Phase 10: the interactive entries list + gamification strip is client-loaded
// after hydration. Its server-rendered fallback still includes the day's entry
// names so the first HTML response contains today's entries without JS (P7-AC-1).
export function EntriesSectionLazy({
  date,
  viewDay,
  dayLoading,
  loadingDayMissing,
  pendingForDate,
  newEntryIds,
  gamification,
  onSnapshot,
  onDelete,
  onCorrect,
  onFavoriteSaved,
}: {
  date: string;
  viewDay: DayView;
  dayLoading: boolean;
  loadingDayMissing: boolean;
  pendingForDate: PendingRow[];
  newEntryIds: Set<string>;
  gamification: DayView["gamification"];
  onSnapshot: (snapshot: DashboardSnapshot) => void;
  onDelete: (id: string) => Promise<void>;
  onCorrect: (entry: DayView["entries"][number]) => void;
  onFavoriteSaved: (favorite: FavoritesAndRecents["favoriteMeals"][number]) => void;
}) {
  const mounted = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  const fallback = (
    <section className="entries-fallback" aria-label="Entries for the day">
      {viewDay.entries.length === 0 ? (
        <p className="muted">No entries for this day yet.</p>
      ) : (
        viewDay.entries.map((entry) => (
          <div key={entry.id} className="card entries-fallback-card">
            <strong>{entry.name}</strong>
            <div className="muted entries-fallback-meta">
              {Math.round(entry.kcal)} kcal · P {Math.round(entry.proteinG * 10) / 10}g · C{" "}
              {Math.round(entry.carbsG * 10) / 10}g · F {Math.round(entry.fatG * 10) / 10}g
            </div>
          </div>
        ))
      )}
    </section>
  );

  if (!mounted) return fallback;

  return (
    <Suspense fallback={fallback}>
      <EntriesSection
        date={date}
        viewDay={viewDay}
        dayLoading={dayLoading}
        loadingDayMissing={loadingDayMissing}
        pendingForDate={pendingForDate}
        newEntryIds={newEntryIds}
        gamification={gamification}
        onSnapshot={onSnapshot}
        onDelete={onDelete}
        onCorrect={onCorrect}
        onFavoriteSaved={onFavoriteSaved}
      />
    </Suspense>
  );
}
