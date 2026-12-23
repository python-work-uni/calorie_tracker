"use client";

import { useRef, useState } from "react";
import {
  deleteFavoriteMealAction,
  deletePantryItemAction,
  getFavoritesAndRecents,
  relogFavoriteMeal,
  relogPantryItem,
  relogRecentMeal,
  saveFavoriteMealAction,
} from "./actions";
import type { DashboardSnapshot } from "@/lib/dashboard-data";
import { r0, r1, todayKey, type OptimisticDraft } from "./dashboard-shared";

type FavoritesData = Awaited<ReturnType<typeof getFavoritesAndRecents>>;

function PanelSpinner() {
  return <span className="spinner" data-spinner aria-hidden="true" />;
}

export default function FavoritesPanel({
  data,
  error,
  date,
  onSnapshot,
  onBeginOptimistic,
  onCommitOptimistic,
  onRollbackOptimistic,
  onAnnounce,
  onDataChange,
}: {
  data: FavoritesData | null;
  error: string | null;
  date: string;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
  onBeginOptimistic: (drafts: OptimisticDraft[]) => string[];
  onCommitOptimistic: (ids: string[], snapshot: DashboardSnapshot) => void;
  onRollbackOptimistic: (ids: string[]) => void;
  onAnnounce: (message: string) => void;
  onDataChange: (updater: (prev: FavoritesData | null) => FavoritesData | null) => void;
}) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [gramsById, setGramsById] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const busyRef = useRef(false);

  async function runAction<T extends DashboardSnapshot>(
    key: string,
    fn: () => Promise<T>,
    after?: (result: T) => void,
  ) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyKey(key);
    setActionError(null);
    try {
      const result = await fn();
      onSnapshot(result);
      after?.(result);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not complete that action.");
    } finally {
      busyRef.current = false;
      setBusyKey(null);
    }
  }

  async function runRelog<T extends DashboardSnapshot>(
    key: string,
    optimistic: OptimisticDraft[],
    fn: () => Promise<T>,
  ) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyKey(key);
    setActionError(null);
    const tempIds = onBeginOptimistic(optimistic);
    onAnnounce("Re-logging entry…");
    try {
      const result = await fn();
      onCommitOptimistic(tempIds, result);
      onAnnounce("Entry re-logged and added.");
    } catch (err) {
      onRollbackOptimistic(tempIds);
      setActionError(err instanceof Error ? err.message : "Could not complete that action.");
      onAnnounce("Could not re-log entry. Please try again.");
    } finally {
      busyRef.current = false;
      setBusyKey(null);
    }
  }

  return (
    <section className="card" style={{ padding: 16, marginTop: 12, display: "grid", gap: 12 }}>
      <h2 style={{ marginTop: 0, fontSize: 17 }}>Favorites &amp; Recent</h2>
      {error || actionError ? (
        <p role="alert" style={{ color: "var(--danger)", margin: 0 }}>
          {actionError ?? error}
        </p>
      ) : null}
      {!data ? (
        <p className="muted" style={{ margin: 0 }}>Loading…</p>
      ) : (
        <>
          <div>
            <h3 style={{ fontSize: 15, margin: "0 0 6px" }}>Pantry</h3>
            {data.pantryItems.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                No Pantry items yet. Save a scanned label or barcode product to reuse it here.
              </p>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
                {data.pantryItems.map((item) => (
                  <li key={item.id} className="card" style={{ padding: 10, display: "grid", gap: 6 }}>
                    <strong>{item.name}</strong>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {r1(item.kcalPer100g)} kcal/100g · P {r1(item.proteinPer100g)}g · C{" "}
                      {r1(item.carbsPer100g)}g · F {r1(item.fatPer100g)}g · default {item.defaultServingGrams}g
                    </span>
                    <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
                      Re-log grams for {item.name}
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={gramsById[item.id] ?? ""}
                        placeholder={`Default ${item.defaultServingGrams}g`}
                        onChange={(e) => setGramsById((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      />
                    </label>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyKey === `${item.id}-relog`}
                        aria-busy={busyKey === `${item.id}-relog` ? "true" : undefined}
                        onClick={() => {
                          const raw = (gramsById[item.id] ?? "").trim();
                          const grams = raw ? Number(raw) : item.defaultServingGrams;
                          const optimisticGrams =
                            Number.isFinite(grams) && grams > 0 ? grams : item.defaultServingGrams;
                          const ratio = optimisticGrams / 100;
                          void runRelog(
                            `${item.id}-relog`,
                            [
                              {
                                name: item.name,
                                kcal: item.kcalPer100g * ratio,
                                proteinG: item.proteinPer100g * ratio,
                                carbsG: item.carbsPer100g * ratio,
                                fatG: item.fatPer100g * ratio,
                                busyLabel: "Re-logging…",
                              },
                            ],
                            async () => {
                              const opts = raw ? { grams: Number(raw) } : {};
                              return await relogPantryItem(item.id, date, opts, todayKey());
                            },
                          );
                        }}
                      >
                        {busyKey === `${item.id}-relog` ? <><PanelSpinner />Re-logging…</> : "Re-log"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-destructive"
                        disabled={busyKey === `${item.id}-remove`}
                        aria-busy={busyKey === `${item.id}-remove` ? "true" : undefined}
                        onClick={() =>
                          void runAction(
                            `${item.id}-remove`,
                            () => deletePantryItemAction(item.id, date, todayKey()),
                            () => onDataChange((prev) => prev ? { ...prev, pantryItems: prev.pantryItems.filter((entry) => entry.id !== item.id) } : prev),
                          )
                        }
                      >
                        {busyKey === `${item.id}-remove` ? <><PanelSpinner />Removing…</> : "Remove from Pantry"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 style={{ fontSize: 15, margin: "0 0 6px" }}>Favorites</h3>
            {data.favoriteMeals.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                No saved Favorites yet. Use Save to Favorites on a day entry, grouped card, or Recent meal.
              </p>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
                {data.favoriteMeals.map((fav) => {
                  const kcal = fav.items.reduce((sum, it) => sum + it.kcal, 0);
                  const protein = fav.items.reduce((sum, it) => sum + it.proteinG, 0);
                  const carbs = fav.items.reduce((sum, it) => sum + it.carbsG, 0);
                  const fat = fav.items.reduce((sum, it) => sum + it.fatG, 0);
                  return (
                    <li key={fav.id} className="card" style={{ padding: 10, display: "grid", gap: 6 }}>
                      <strong>{fav.name}</strong>
                      <span className="muted" style={{ fontSize: 12 }}>
                        {fav.kind === "group" ? `${fav.items.length} items` : "Single item"} · {r0(kcal)} kcal · P{" "}
                        {r1(protein)}g · C {r1(carbs)}g · F {r1(fat)}g
                      </span>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busyKey === `${fav.id}-relog`}
                          aria-busy={busyKey === `${fav.id}-relog` ? "true" : undefined}
                          onClick={() =>
                            void runRelog(
                              `${fav.id}-relog`,
                              fav.items.map((it) => ({
                                name: it.name,
                                kcal: it.kcal,
                                proteinG: it.proteinG,
                                carbsG: it.carbsG,
                                fatG: it.fatG,
                                busyLabel: "Re-logging…",
                              })),
                              () => relogFavoriteMeal(fav.id, date, todayKey()),
                            )
                          }
                        >
                          {busyKey === `${fav.id}-relog` ? <><PanelSpinner />Re-logging…</> : "Re-log"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-destructive"
                          disabled={busyKey === `${fav.id}-remove`}
                          aria-busy={busyKey === `${fav.id}-remove` ? "true" : undefined}
                          onClick={() =>
                            void runAction(
                              `${fav.id}-remove`,
                              () => deleteFavoriteMealAction(fav.id, date, todayKey()),
                              () => onDataChange((prev) => prev ? { ...prev, favoriteMeals: prev.favoriteMeals.filter((entry) => entry.id !== fav.id) } : prev),
                            )
                          }
                        >
                          {busyKey === `${fav.id}-remove` ? <><PanelSpinner />Removing…</> : "Remove from Favorites"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div>
            <h3 style={{ fontSize: 15, margin: "0 0 6px" }}>Recent meals</h3>
            {data.recentMeals.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>No recent meals yet.</p>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
                {data.recentMeals.map((recent) => (
                  <li key={recent.key} className="card" style={{ padding: 10, display: "grid", gap: 6 }}>
                    <strong>{recent.name}</strong>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {recent.kind === "group" ? `${recent.items.length} items` : "Single item"} ·{" "}
                      {r0(recent.totalKcal)} kcal · P {r1(recent.totalProteinG)}g · C{" "}
                      {r1(recent.totalCarbsG)}g · F {r1(recent.totalFatG)}g
                    </span>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyKey === `${recent.key}-relog`}
                        aria-busy={busyKey === `${recent.key}-relog` ? "true" : undefined}
                        onClick={() =>
                          void runRelog(
                            `${recent.key}-relog`,
                            recent.items.map((it) => ({
                              name: it.name,
                              kcal: it.kcal,
                              proteinG: it.proteinG,
                              carbsG: it.carbsG,
                              fatG: it.fatG,
                              busyLabel: "Re-logging…",
                            })),
                            () => relogRecentMeal(recent, date, todayKey()),
                          )
                        }
                      >
                        {busyKey === `${recent.key}-relog` ? <><PanelSpinner />Re-logging…</> : "Re-log"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busyKey === `${recent.key}-save`}
                        aria-busy={busyKey === `${recent.key}-save` ? "true" : undefined}
                        onClick={() =>
                          void runAction(
                            `${recent.key}-save`,
                            () =>
                              saveFavoriteMealAction(
                                {
                                  name: recent.name,
                                  items: recent.items.map((it) => ({
                                    name: it.name,
                                    kcal: it.kcal,
                                    proteinG: it.proteinG,
                                    carbsG: it.carbsG,
                                    fatG: it.fatG,
                                    grams: it.grams,
                                    quantity: it.quantity,
                                    unit: it.unit,
                                    assumptionNote: it.assumptionNote,
                                  })),
                                },
                                date,
                                todayKey(),
                              ),
                            (result) => onDataChange((prev) => prev ? { ...prev, favoriteMeals: [result.favorite, ...prev.favoriteMeals] } : prev),
                          )
                        }
                      >
                        {busyKey === `${recent.key}-save` ? <><PanelSpinner />Saving…</> : "Save to Favorites"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
