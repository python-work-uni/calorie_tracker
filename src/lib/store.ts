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
import type { TargetSnapshot } from "./dates";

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

export interface AppSettings {
  foodDefaults: {
    meatVegDefault: "raw" | "cooked";
    riceDefault: "cooked" | "raw";
    extraRules: string;
  };
  theme: "system" | "light" | "dark";
  goal: (Omit<TargetSnapshot, "date"> & { proteinG: number }) | null;
  manualGoal: { kcal: number; proteinG: number; carbsG: number; fatG: number } | null;
  passcodeHash: string | null;
}

export interface SessionRecord {
  tokenHash: string;
  createdAt: number;
  lastUsedAt: number;
  expiresAt: number;
}

interface StoreShape {
  entries: FoodEntry[];
  snapshots: TargetSnapshot[];
  sessions: Map<string, SessionRecord>;
  settings: AppSettings;
}

const globalForStore = globalThis as unknown as { __calorieStore?: StoreShape };

function defaultSettings(): AppSettings {
  return {
    foodDefaults: {
      meatVegDefault: "raw",
      riceDefault: "cooked",
      extraRules: "",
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
    };
  }
  return globalForStore.__calorieStore;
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
  return entry;
}

export function updateEntry(
  id: string,
  patch: Partial<Pick<FoodEntry, "name" | "kcal" | "proteinG" | "carbsG" | "fatG" | "grams" | "quantity" | "unit">>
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
  return getStore().settings;
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const settings = getStore().settings;
  Object.assign(settings, patch);
  return settings;
}

// Sets (or replaces) today's snapshot and the current goal. Snapshots for
// completed past dates are never touched here (AC-25).
export function setGoalForDate(
  localDate: string,
  goal: Omit<TargetSnapshot, "date">
): TargetSnapshot {
  const store = getStore();
  const snapshot: TargetSnapshot = { date: localDate, ...goal };
  const idx = store.snapshots.findIndex((s) => s.date === localDate);
  if (idx >= 0) store.snapshots[idx] = snapshot;
  else store.snapshots.push(snapshot);
  store.settings.goal = goal;
  return snapshot;
}

export function listSnapshots(): TargetSnapshot[] {
  return [...getStore().snapshots];
}
