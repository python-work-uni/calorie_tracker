// Favorites, Pantry, and Recent Meals one-tap re-log logic (P4-T2).
// Pure functions with relative .ts imports so node --test loads them directly.
// Re-logging bypasses AI/search entirely (AC-22).

import type { EntryInput, FavoriteMeal, FoodEntry, PantryItem } from "./store.ts";

export interface RecentMeal {
  key: string;
  kind: "single" | "group";
  name: string;
  lastLoggedAt: string;
  lastLocalDate: string;
  totalKcal: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  items: FoodEntry[];
}

function activeEntries(entries: FoodEntry[]): FoodEntry[] {
  return entries.filter((e) => !e.deletedAt);
}

function itemSignature(item: {
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  grams: number | null;
  quantity: number | null;
  unit: string | null;
  assumptionNote: string | null;
}): string {
  return JSON.stringify([
    item.name.trim().toLowerCase(),
    Math.round(item.kcal * 100) / 100,
    Math.round(item.proteinG * 100) / 100,
    Math.round(item.carbsG * 100) / 100,
    Math.round(item.fatG * 100) / 100,
    item.grams,
    item.quantity,
    item.unit,
    item.assumptionNote,
  ]);
}

export function deriveRecentMeals(entries: FoodEntry[], limit?: number): RecentMeal[] {
  const active = activeEntries(entries);

  // Group entries by groupId (grouped meals) or by entry id (singles).
  const groups = new Map<string, FoodEntry[]>();
  for (const entry of active) {
    const groupKey = entry.groupId ? `group:${entry.groupId}` : `entry:${entry.id}`;
    const bucket = groups.get(groupKey);
    if (bucket) bucket.push(entry);
    else groups.set(groupKey, [entry]);
  }

  const candidates: RecentMeal[] = [];
  for (const bucket of groups.values()) {
    const sorted = [...bucket].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const kind: "single" | "group" = sorted[0].groupId ? "group" : "single";
    const itemSigs = sorted.map(itemSignature);
    const key = `${kind}:${itemSigs.join("|")}`;
    const last = sorted[sorted.length - 1];
    const name =
      kind === "single" ? sorted[0].name : sorted.map((e) => e.name).join(" + ");
    candidates.push({
      key,
      kind,
      name,
      lastLoggedAt: last.createdAt,
      lastLocalDate: last.localDate,
      totalKcal: sorted.reduce((s, e) => s + e.kcal, 0),
      totalProteinG: sorted.reduce((s, e) => s + e.proteinG, 0),
      totalCarbsG: sorted.reduce((s, e) => s + e.carbsG, 0),
      totalFatG: sorted.reduce((s, e) => s + e.fatG, 0),
      items: sorted,
    });
  }

  // Deduplicate identical meals, keeping the most recently logged instance.
  const byKey = new Map<string, RecentMeal>();
  for (const candidate of candidates) {
    const existing = byKey.get(candidate.key);
    if (!existing || candidate.lastLoggedAt > existing.lastLoggedAt) {
      byKey.set(candidate.key, candidate);
    }
  }

  const recent = [...byKey.values()].sort((a, b) =>
    b.lastLoggedAt.localeCompare(a.lastLoggedAt),
  );
  return typeof limit === "number" && limit >= 0 ? recent.slice(0, limit) : recent;
}

export function buildRelogEntriesFromPantry(
  item: PantryItem,
  localDate: string,
  opts: { grams?: number } = {},
): EntryInput[] {
  const grams = opts.grams === undefined ? item.defaultServingGrams : opts.grams;
  if (typeof grams !== "number" || !Number.isFinite(grams) || grams <= 0) {
    throw new Error("Re-log grams must be a positive number.");
  }
  const ratio = grams / 100;
  return [
    {
      localDate,
      name: item.name,
      kcal: item.kcalPer100g * ratio,
      proteinG: item.proteinPer100g * ratio,
      carbsG: item.carbsPer100g * ratio,
      fatG: item.fatPer100g * ratio,
      grams,
      quantity: null,
      unit: null,
      groupId: null,
      assumptionNote: item.assumptionNote ?? null,
    },
  ];
}

function favoriteItemsToEntries(
  items: FavoriteMeal["items"],
  localDate: string,
): EntryInput[] {
  return items.map((item) => ({
    localDate,
    name: item.name,
    kcal: item.kcal,
    proteinG: item.proteinG,
    carbsG: item.carbsG,
    fatG: item.fatG,
    grams: item.grams,
    quantity: item.quantity,
    unit: item.unit,
    groupId: null,
    assumptionNote: item.assumptionNote,
  }));
}

export function buildRelogEntriesFromFavorite(
  favorite: FavoriteMeal,
  localDate: string,
): EntryInput[] {
  if (!favorite || !Array.isArray(favorite.items) || favorite.items.length === 0) {
    throw new Error("Favorite has no items to re-log.");
  }
  return favoriteItemsToEntries(favorite.items, localDate);
}

export function buildRelogEntriesFromRecent(
  recent: RecentMeal,
  localDate: string,
): EntryInput[] {
  if (!recent || !Array.isArray(recent.items) || recent.items.length === 0) {
    throw new Error("Recent meal has no items to re-log.");
  }
  return recent.items.map((item) => ({
    localDate,
    name: item.name,
    kcal: item.kcal,
    proteinG: item.proteinG,
    carbsG: item.carbsG,
    fatG: item.fatG,
    grams: item.grams,
    quantity: item.quantity,
    unit: item.unit,
    groupId: null,
    assumptionNote: item.assumptionNote,
  }));
}
