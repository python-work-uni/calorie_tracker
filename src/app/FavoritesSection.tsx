"use client";

import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import type { DashboardSnapshot } from "@/lib/dashboard-data";
import type { OptimisticDraft } from "./dashboard-shared";

const FavoritesPanel = lazy(() =>
  import("./FavoritesPanel"),
);

type FavoritesData = Awaited<
  ReturnType<typeof import("./actions").getFavoritesAndRecents>
>;

// Phase 10: the small trigger shell is part of the initial dashboard so the
// disclosure works as soon as the page hydrates (Phase 9 keyboard/a11y
// contract), while the heavier Favorites/Pantry/Recent panel is lazy-loaded
// only when the section is opened.
export function FavoritesSection({
  date,
  version,
  onSnapshot,
  onBeginOptimistic,
  onCommitOptimistic,
  onRollbackOptimistic,
  onAnnounce,
}: {
  date: string;
  version: number;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
  onBeginOptimistic: (drafts: OptimisticDraft[]) => string[];
  onCommitOptimistic: (ids: string[], snapshot: DashboardSnapshot) => void;
  onRollbackOptimistic: (ids: string[]) => void;
  onAnnounce: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<FavoritesData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { getFavoritesAndRecents } = await import("./actions");
      setData(await getFavoritesAndRecents());
      setError(null);
    } catch {
      setError("Could not load Favorites & Recent right now.");
    }
  }, []);

  useEffect(() => {
    if (version > 0 && (open || data !== null)) {
      const timer = setTimeout(() => {
        void load();
      }, 0);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next) await load();
  }

  return (
    <>
      <div style={{ marginTop: 16 }}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void toggle()}
          aria-expanded={open}
        >
          Favorites &amp; Recent
        </button>
      </div>
      {open ? (
        <Suspense fallback={<p className="muted">Loading…</p>}>
        <FavoritesPanel
          data={data}
          error={error}
          date={date}
          onSnapshot={onSnapshot}
          onBeginOptimistic={onBeginOptimistic}
          onCommitOptimistic={onCommitOptimistic}
          onRollbackOptimistic={onRollbackOptimistic}
          onAnnounce={onAnnounce}
          onDataChange={setData}
        />
        </Suspense>
      ) : null}
    </>
  );
}
