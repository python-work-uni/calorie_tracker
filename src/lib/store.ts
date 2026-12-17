// Server-side data store (Phase 1).
//
// Persistence note (residual risk, ROADMAP U1): the Supabase schema in
// supabase/migrations/ defines the production tables. Until the hosted
// Supabase project is provisioned and SUPABASE_URL /
// SUPABASE_SERVICE_ROLE_KEY are set, this module serves an in-memory
// store with identical shapes so local development and the manual loop
// work end-to-end. The in-memory store is process-local and volatile;
// it is a development fallback only, never a production database.

import { randomUUID } from "node:crypto";
import { shiftLocalDate, type TargetSnapshot } from "./dates.ts";
import type { GoalSelection, TdeeProfile } from "./tdee.ts";

export interface FoodEntry {
  id: string;
  groupId: string | null;
  localDate: string; // YYYY-MM-DD in the user's local timezone
  createdAt: string; // ISO timestamp (UTC)
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  grams: number | null;
  quantity: number | null;
  unit: string | null;
  assumptionNote: string | null;
  deletedAt: string | null;
}

export interface AiSettings {
  // Non-secret provider/model overrides only (AC-3): never API keys.
  primaryProvider: "opencode_go" | "openrouter" | null;
  opencodeGoModel: string;
  openrouterModel: string;
}

export interface AppSettings {
  foodDefaults: {
    meatVegDefault: "raw" | "cooked";
    riceDefault: "cooked" | "raw";
    extraRules: string;
  };
  aiSettings: AiSettings;
  theme: "system" | "light" | "dark";
  goal: (Omit<TargetSnapshot, "date"> & { proteinG: number }) | null;
  manualGoal: { kcal: number; proteinG: number; carbsG: number; fatG: number } | null;
  tdeeProfile: TdeeProfile | null;
  tdeeGoalSelection: GoalSelection | null;
  autoRecalcTdee: boolean;
  passcodeHash: string | null;
}

export interface SessionRecord {
  tokenHash: string;
  createdAt: number;
  lastUsedAt: number;
  expiresAt: number;
}

export interface PantryItem {
  id: string;
  name: string;
  brand: string | null;
  barcode: string | null;
  kcalPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  defaultServingGrams: number;
  assumptionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PantryItemInput {
  name: string;
  brand?: string | null;
  barcode?: string | null;
  kcalPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  defaultServingGrams: number;
  assumptionNote?: string | null;
}

export interface FavoriteMealItem {
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  grams: number | null;
  quantity: number | null;
  unit: string | null;
  assumptionNote: string | null;
}

export interface FavoriteMeal {
  id: string;
  name: string;
  kind: "single" | "group";
  items: FavoriteMealItem[];
  createdAt: string;
  updatedAt: string;
}

export interface FavoriteMealInput {
  name: string;
  items: Array<Partial<Omit<FavoriteMealItem, "name">> & { name: string }>;
}

export interface WeightCheckIn {
  id: string;
  localDate: string;
  weightKg: number;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

interface StoreShape {
  entries: FoodEntry[];
  snapshots: TargetSnapshot[];
  sessions: Map<string, SessionRecord>;
  settings: AppSettings;
  pantryItems: PantryItem[];
  favoriteMeals: FavoriteMeal[];
  weightCheckIns: WeightCheckIn[];
}

const globalForStore = globalThis as unknown as { __calorieStore?: StoreShape };

function defaultSettings(): AppSettings {
  return {
    foodDefaults: {
      meatVegDefault: "raw",
      riceDefault: "cooked",
      extraRules: "",
    },
    aiSettings: {
      primaryProvider: null,
      opencodeGoModel: "",
      openrouterModel: "",
    },
    theme: "system",
    goal: {
      kcal: 2000,
      proteinG: 150,
      carbsG: 200,
      fatG: 65,
      kind: "limit",
    },
    manualGoal: null,
    tdeeProfile: null,
    tdeeGoalSelection: null,
    autoRecalcTdee: false,
    passcodeHash: null,
  };
}

export function getStore(): StoreShape {
  if (!globalForStore.__calorieStore) {
    globalForStore.__calorieStore = {
      entries: [],
      snapshots: [],
      sessions: new Map(),
      settings: defaultSettings(),
      pantryItems: [],
      favoriteMeals: [],
      weightCheckIns: [],
    };
  }
  const store = globalForStore.__calorieStore;
  if (!Array.isArray(store.pantryItems)) store.pantryItems = [];
  if (!Array.isArray(store.favoriteMeals)) store.favoriteMeals = [];
  if (!Array.isArray(store.weightCheckIns)) store.weightCheckIns = [];
  return store;
}

export function newId(): string {
  return randomUUID();
}

export function listEntries(localDate: string): FoodEntry[] {
  return getStore()
    .entries.filter((e) => e.localDate === localDate && !e.deletedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function createEntry(input: {
  localDate: string;
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  grams?: number | null;
  quantity?: number | null;
  unit?: string | null;
  groupId?: string | null;
  assumptionNote?: string | null;
}): FoodEntry {
  const entry: FoodEntry = {
    id: newId(),
    groupId: input.groupId ?? null,
    localDate: input.localDate,
    createdAt: new Date().toISOString(),
    name: input.name,
    kcal: input.kcal,
    proteinG: input.proteinG,
    carbsG: input.carbsG,
    fatG: input.fatG,
    grams: input.grams ?? null,
    quantity: input.quantity ?? null,
    unit: input.unit ?? null,
    assumptionNote: input.assumptionNote ?? null,
    deletedAt: null,
  };
  getStore().entries.push(entry);
  // Freeze the target active on the entry's date at creation time so a
  // later goal change can never rewrite that day (AC-25).
  materialiseSnapshot(entry.localDate, currentTarget());
  return entry;
}

export type EntryInput = Parameters<typeof createEntry>[0];

// One submission: >1 item shares a groupId rendered as a bordered grouped
// card (AC-17); a single item stays ungrouped.
export function createEntriesSubmission(inputs: EntryInput[]): FoodEntry[] {
  if (inputs.length === 0) return [];
  const groupId = inputs.length > 1 ? newId() : null;
  return inputs.map((input) => createEntry({ ...input, groupId }));
}

export function currentTarget(): Omit<TargetSnapshot, "date"> {
  const settings = getSettings();
  if (settings.manualGoal) return { ...settings.manualGoal, kind: "limit" };
  return (
    settings.goal ?? { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" as const }
  );
}

export function materialiseSnapshot(
  localDate: string,
  goal: Omit<TargetSnapshot, "date">
): TargetSnapshot {
  const store = getStore();
  const existing = store.snapshots.find((s) => s.date === localDate);
  if (existing) return existing;
  const snapshot: TargetSnapshot = { date: localDate, ...goal };
  store.snapshots.push(snapshot);
  return snapshot;
}

// Fill every missing date before `localDate` (back to the earliest known
// date) with `goal` — the target that was active then (AC-25).
function backfillSnapshotsBefore(localDate: string, goal: Omit<TargetSnapshot, "date">): void {
  const store = getStore();
  const known = [
    ...store.snapshots.map((s) => s.date),
    ...store.entries.map((e) => e.localDate),
    localDate,
  ].sort();
  let cursor = known[0];
  let guard = 0;
  while (cursor < localDate && guard++ < 4000) {
    materialiseSnapshot(cursor, goal);
    cursor = shiftLocalDate(cursor, 1);
  }
}

// Target for a date for serving: snapshot if present, else materialise
// one from the current target so future goal changes cannot rewrite it.
export function resolveStoredTarget(localDate: string): TargetSnapshot {
  const existing = getStore().snapshots.find((s) => s.date === localDate);
  if (existing) return existing;
  return materialiseSnapshot(localDate, currentTarget());
}

export function getEntryById(id: string): FoodEntry | null {
  return getStore().entries.find((e) => e.id === id && !e.deletedAt) ?? null;
}

export function updateEntry(
  id: string,
  patch: Partial<
    Pick<
      FoodEntry,
      "name" | "kcal" | "proteinG" | "carbsG" | "fatG" | "grams" | "quantity" | "unit" | "assumptionNote"
    >
  >
): FoodEntry | null {
  const entry = getStore().entries.find((e) => e.id === id);
  if (!entry) return null;
  Object.assign(entry, patch);
  return entry;
}

export function softDeleteEntry(id: string): boolean {
  const entry = getStore().entries.find((e) => e.id === id);
  if (!entry) return false;
  entry.deletedAt = new Date().toISOString();
  return true;
}

export function restoreEntry(id: string): boolean {
  const entry = getStore().entries.find((e) => e.id === id);
  if (!entry) return false;
  entry.deletedAt = null;
  return true;
}

export function getSettings(): AppSettings {
  const settings = getStore().settings;
  // Normalize settings created before Phase 2 (e.g. a warm dev process)
  // so aiSettings is always present with unset defaults (P2-T5).
  if (!settings.aiSettings) {
    settings.aiSettings = { primaryProvider: null, opencodeGoModel: "", openrouterModel: "" };
  }
  if (settings.tdeeProfile === undefined) settings.tdeeProfile = null;
  if (settings.tdeeGoalSelection === undefined) settings.tdeeGoalSelection = null;
  if (typeof settings.autoRecalcTdee !== "boolean") settings.autoRecalcTdee = false;
  return settings;
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const settings = getStore().settings;
  Object.assign(settings, patch);
  return getSettings();
}

// Sets (or replaces) the snapshot for `localDate` and the current goal.
// Before the new goal takes over, every earlier date without a snapshot
// is backfilled with the previously active target, and existing past
// snapshots are never rewritten (AC-25).
export function setGoalForDate(
  localDate: string,
  goal: Omit<TargetSnapshot, "date">
): TargetSnapshot {
  const store = getStore();
  backfillSnapshotsBefore(localDate, currentTarget());
  const snapshot: TargetSnapshot = { date: localDate, ...goal };
  const idx = store.snapshots.findIndex((s) => s.date === localDate);
  if (idx >= 0) store.snapshots[idx] = snapshot;
  else store.snapshots.push(snapshot);
  store.settings.goal = goal;
  return snapshot;
}

// Manual override (AC-30): writes the override as the snapshot for the
// given date (so it wins for that day at any time) and records it as the
// current manual goal.
export function applyManualOverride(
  localDate: string,
  input: { kcal: number; proteinG: number; carbsG: number; fatG: number }
): TargetSnapshot {
  const snapshot = setGoalForDate(localDate, { ...input, kind: "limit" });
  getStore().settings.manualGoal = input;
  return snapshot;
}

export function listSnapshots(): TargetSnapshot[] {
  return [...getStore().snapshots];
}

// Phase 3 Favorites/Pantry persistence (P3-T3, AC-11/AC-12/AC-22).
function pantryNumber(value: unknown, field: string, positive = false): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Pantry field "${field}" must be a finite number.`);
  }
  if (positive ? value <= 0 : value < 0) {
    throw new Error(`Pantry field "${field}" must be ${positive ? "positive" : "non-negative"}.`);
  }
  return value;
}

export function savePantryItem(input: PantryItemInput): PantryItem {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name) throw new Error("Pantry item name must be non-empty.");
  const kcalPer100g = pantryNumber(input.kcalPer100g, "kcalPer100g");
  const proteinPer100g = pantryNumber(input.proteinPer100g, "proteinPer100g");
  const carbsPer100g = pantryNumber(input.carbsPer100g, "carbsPer100g");
  const fatPer100g = pantryNumber(input.fatPer100g, "fatPer100g");
  const defaultServingGrams = pantryNumber(
    input.defaultServingGrams,
    "defaultServingGrams",
    true,
  );
  const barcode =
    typeof input.barcode === "string" && input.barcode.trim()
      ? input.barcode.trim()
      : null;
  const brand = typeof input.brand === "string" && input.brand.trim() ? input.brand.trim() : null;
  const assumptionNote =
    typeof input.assumptionNote === "string" && input.assumptionNote.trim()
      ? input.assumptionNote.trim()
      : null;

  const store = getStore();
  const existing = barcode
    ? store.pantryItems.find((item) => item.barcode === barcode)
    : undefined;
  const now = new Date().toISOString();
  if (existing) {
    Object.assign(existing, {
      name,
      brand,
      barcode,
      kcalPer100g,
      proteinPer100g,
      carbsPer100g,
      fatPer100g,
      defaultServingGrams,
      assumptionNote,
      updatedAt: now,
    });
    return existing;
  }
  const item: PantryItem = {
    id: newId(),
    name,
    brand,
    barcode,
    kcalPer100g,
    proteinPer100g,
    carbsPer100g,
    fatPer100g,
    defaultServingGrams,
    assumptionNote,
    createdAt: now,
    updatedAt: now,
  };
  store.pantryItems.push(item);
  return item;
}

export function listPantryItems(): PantryItem[] {
  return [...getStore().pantryItems];
}

export function findPantryItemByBarcode(barcode: string): PantryItem | null {
  const needle = barcode.trim();
  if (!needle) return null;
  return getStore().pantryItems.find((item) => item.barcode === needle) ?? null;
}


// Phase 4 Favorites, weight check-ins, and full chronological entry listing
// (P4-T1, AC-11/AC-22/AC-23/AC-26).
function favoriteNumber(value: unknown, field: string, positive = false): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Favorite field "${field}" must be a finite number.`);
  }
  if (positive ? value <= 0 : value < 0) {
    throw new Error(`Favorite field "${field}" must be ${positive ? "positive" : "non-negative"}.`);
  }
  return value;
}

function normalizeFavoriteItem(raw: FavoriteMealInput["items"][number]): FavoriteMealItem {
  const name = typeof raw?.name === "string" ? raw.name.trim() : "";
  if (!name) throw new Error("Favorite item name must be non-empty.");
  const grams =
    raw.grams === null || raw.grams === undefined
      ? null
      : favoriteNumber(raw.grams, "grams", true);
  const quantity =
    raw.quantity === null || raw.quantity === undefined
      ? null
      : favoriteNumber(raw.quantity, "quantity", true);
  const unit =
    typeof raw.unit === "string" && raw.unit.trim() ? raw.unit.trim() : null;
  const assumptionNote =
    typeof raw.assumptionNote === "string" && raw.assumptionNote.trim()
      ? raw.assumptionNote.trim()
      : null;
  return {
    name,
    kcal: favoriteNumber(raw.kcal ?? 0, "kcal"),
    proteinG: favoriteNumber(raw.proteinG ?? 0, "proteinG"),
    carbsG: favoriteNumber(raw.carbsG ?? 0, "carbsG"),
    fatG: favoriteNumber(raw.fatG ?? 0, "fatG"),
    grams,
    quantity,
    unit,
    assumptionNote,
  };
}

export function saveFavoriteMeal(input: FavoriteMealInput): FavoriteMeal {
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  if (!name) throw new Error("Favorite name must be non-empty.");
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error("Favorite must contain at least one item.");
  }
  const items = input.items.map(normalizeFavoriteItem);
  const now = new Date().toISOString();
  const favorite: FavoriteMeal = {
    id: newId(),
    name,
    kind: items.length > 1 ? "group" : "single",
    items,
    createdAt: now,
    updatedAt: now,
  };
  getStore().favoriteMeals.push(favorite);
  return favorite;
}

export function listFavoriteMeals(): FavoriteMeal[] {
  return [...getStore().favoriteMeals].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

export function deleteFavoriteMeal(id: string): boolean {
  const store = getStore();
  const idx = store.favoriteMeals.findIndex((f) => f.id === id);
  if (idx < 0) return false;
  store.favoriteMeals.splice(idx, 1);
  return true;
}

export function deletePantryItem(id: string): boolean {
  const store = getStore();
  const idx = store.pantryItems.findIndex((item) => item.id === id);
  if (idx < 0) return false;
  store.pantryItems.splice(idx, 1);
  return true;
}

function isValidLocalDate(localDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) return false;
  const [y, m, d] = localDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function saveWeightCheckIn(input: {
  localDate: string;
  weightKg: number;
  note?: string | null;
}): WeightCheckIn {
  const localDate = typeof input.localDate === "string" ? input.localDate : "";
  if (!isValidLocalDate(localDate)) {
    throw new Error("Weight check-in localDate must be a valid YYYY-MM-DD date.");
  }
  if (typeof input.weightKg !== "number" || !Number.isFinite(input.weightKg) || input.weightKg <= 0) {
    throw new Error("Weight check-in weightKg must be a positive number.");
  }
  const note =
    typeof input.note === "string" && input.note.trim() ? input.note.trim() : null;
  const store = getStore();
  const now = new Date().toISOString();
  const existing = store.weightCheckIns.find((w) => w.localDate === localDate);
  if (existing) {
    existing.weightKg = input.weightKg;
    existing.note = note;
    existing.updatedAt = now;
    return existing;
  }
  const record: WeightCheckIn = {
    id: newId(),
    localDate,
    weightKg: input.weightKg,
    note,
    createdAt: now,
    updatedAt: now,
  };
  store.weightCheckIns.push(record);
  return record;
}

export function listWeightCheckIns(): WeightCheckIn[] {
  return [...getStore().weightCheckIns].sort((a, b) =>
    a.localDate.localeCompare(b.localDate),
  );
}

export function deleteWeightCheckIn(id: string): boolean {
  const store = getStore();
  const idx = store.weightCheckIns.findIndex((w) => w.id === id);
  if (idx < 0) return false;
  store.weightCheckIns.splice(idx, 1);
  return true;
}

export function listAllEntries(): FoodEntry[] {
  return getStore()
    .entries.filter((e) => !e.deletedAt)
    .sort(
      (a, b) =>
        a.localDate.localeCompare(b.localDate) ||
        a.createdAt.localeCompare(b.createdAt),
    );
}
