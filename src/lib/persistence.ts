// Server-side persistence backend (Phase 5, P5-T1).
//
// Zero-dependency PostgREST adapter selected when both SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are non-empty; otherwise the process-local
// in-memory fallback from Phases 1-4 remains in use for offline dev/tests.
// No new SQL migrations: every table maps to the existing Phase 1-4 schema.
// Server-only: the service-role key is never returned, logged, or included
// in thrown error messages.

import { randomUUID } from "node:crypto";
import { shiftLocalDate, type TargetSnapshot } from "./dates.ts";
import type { GoalSelection, TdeeProfile } from "./tdee.ts";
import {
  calculateCardioKcal,
  type CardioMachine,
  type CardioSession,
  type CardioSessionInput,
} from "./cardio.ts";

export type { CardioMachine, CardioSession, CardioSessionInput } from "./cardio.ts";

export interface FoodEntry {
  id: string;
  groupId: string | null;
  localDate: string;
  createdAt: string;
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

export interface EntryInput {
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
}

// Documented cap for bounded recent-meal queries (P8-AC-2).
export const RECENT_ENTRIES_CAP = 100;

export interface DailyLogTotal {
  localDate: string;
  kcal: number;
}

export interface PersistenceBackend {
  listEntries(localDate: string): Promise<FoodEntry[]>;
  listEntriesInRange(startDate: string, endDate: string): Promise<FoodEntry[]>;
  listSnapshotsInRange(startDate: string, endDate: string): Promise<TargetSnapshot[]>;
  listDailyLogTotals(): Promise<DailyLogTotal[]>;
  listRecentEntries(limit?: number): Promise<FoodEntry[]>;
  createEntry(input: EntryInput): Promise<FoodEntry>;
  createEntriesSubmission(inputs: EntryInput[]): Promise<FoodEntry[]>;
  currentTarget(): Promise<Omit<TargetSnapshot, "date">>;
  materialiseSnapshot(
    localDate: string,
    goal: Omit<TargetSnapshot, "date">,
  ): Promise<TargetSnapshot>;
  resolveStoredTarget(localDate: string): Promise<TargetSnapshot>;
  getEntryById(id: string): Promise<FoodEntry | null>;
  updateEntry(
    id: string,
    patch: Partial<
      Pick<
        FoodEntry,
        "name" | "kcal" | "proteinG" | "carbsG" | "fatG" | "grams" | "quantity" | "unit" | "assumptionNote"
      >
    >,
  ): Promise<FoodEntry | null>;
  softDeleteEntry(id: string): Promise<boolean>;
  restoreEntry(id: string): Promise<boolean>;
  getSettings(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  setGoalForDate(
    localDate: string,
    goal: Omit<TargetSnapshot, "date">,
  ): Promise<TargetSnapshot>;
  applyManualOverride(
    localDate: string,
    input: { kcal: number; proteinG: number; carbsG: number; fatG: number },
  ): Promise<TargetSnapshot>;
  listSnapshots(): Promise<TargetSnapshot[]>;
  savePantryItem(input: PantryItemInput): Promise<PantryItem>;
  listPantryItems(): Promise<PantryItem[]>;
  findPantryItemByBarcode(barcode: string): Promise<PantryItem | null>;
  saveFavoriteMeal(input: FavoriteMealInput): Promise<FavoriteMeal>;
  listFavoriteMeals(): Promise<FavoriteMeal[]>;
  deleteFavoriteMeal(id: string): Promise<boolean>;
  deletePantryItem(id: string): Promise<boolean>;
  saveWeightCheckIn(input: {
    localDate: string;
    weightKg: number;
    note?: string | null;
  }): Promise<WeightCheckIn>;
  listWeightCheckIns(): Promise<WeightCheckIn[]>;
  deleteWeightCheckIn(id: string): Promise<boolean>;
  listAllEntries(): Promise<FoodEntry[]>;
  saveSessionRecord(record: SessionRecord): Promise<void>;
  getSessionRecord(tokenHash: string): Promise<SessionRecord | null>;
  updateSessionRecord(
    tokenHash: string,
    patch: Partial<Omit<SessionRecord, "tokenHash">>,
  ): Promise<SessionRecord | null>;
  deleteSessionRecord(tokenHash: string): Promise<boolean>;
  deleteAllSessionRecords(): Promise<void>;
  cleanupExpiredSessionRecords(nowMs: number): Promise<number>;
  listCardioSessions(localDate: string): Promise<CardioSession[]>;
  listAllCardioSessions(): Promise<CardioSession[]>;
  createCardioSession(input: CardioSessionInput): Promise<CardioSession>;
  updateCardioSession(
    id: string,
    input: CardioSessionInput,
  ): Promise<CardioSession | null>;
  deleteCardioSession(id: string): Promise<boolean>;
}

export interface PersistenceConfig {
  backend: "postgrest" | "memory";
  supabaseUrl: string | null;
}

export function resolvePersistenceConfig(
  env: Record<string, string | undefined> = process.env,
): PersistenceConfig {
  const url = typeof env.SUPABASE_URL === "string" ? env.SUPABASE_URL.trim() : "";
  const key =
    typeof env.SUPABASE_SERVICE_ROLE_KEY === "string"
      ? env.SUPABASE_SERVICE_ROLE_KEY.trim()
      : "";
  if (url && key) {
    return { backend: "postgrest", supabaseUrl: url };
  }
  return { backend: "memory", supabaseUrl: url || null };
}

export function newId(): string {
  return randomUUID();
}

// ---------------------------------------------------------------------------
// Process-local in-memory fallback (Phases 1-4 semantics).

interface StoreShape {
  entries: FoodEntry[];
  snapshots: TargetSnapshot[];
  sessions: Map<string, SessionRecord>;
  settings: AppSettings;
  pantryItems: PantryItem[];
  favoriteMeals: FavoriteMeal[];
  weightCheckIns: WeightCheckIn[];
  cardioSessions: CardioSession[];
}

const globalForStore = globalThis as unknown as { __calorieStore?: StoreShape };

function defaultGoal(): Omit<TargetSnapshot, "date"> {
  return {
    kcal: 2000,
    proteinG: 150,
    carbsG: 200,
    fatG: 65,
    kind: "limit",
  };
}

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
    goal: defaultGoal(),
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
      cardioSessions: [],
    };
  }
  const store = globalForStore.__calorieStore;
  if (!Array.isArray(store.pantryItems)) store.pantryItems = [];
  if (!Array.isArray(store.favoriteMeals)) store.favoriteMeals = [];
  if (!Array.isArray(store.weightCheckIns)) store.weightCheckIns = [];
  if (!Array.isArray(store.cardioSessions)) store.cardioSessions = [];
  return store;
}

function memoryGetSettings(): AppSettings {
  const settings = getStore().settings;
  if (!settings.aiSettings) {
    settings.aiSettings = { primaryProvider: null, opencodeGoModel: "", openrouterModel: "" };
  }
  if (settings.tdeeProfile === undefined) settings.tdeeProfile = null;
  if (settings.tdeeGoalSelection === undefined) settings.tdeeGoalSelection = null;
  if (typeof settings.autoRecalcTdee !== "boolean") settings.autoRecalcTdee = false;
  return settings;
}

function memoryCurrentTarget(): Omit<TargetSnapshot, "date"> {
  const settings = memoryGetSettings();
  if (settings.manualGoal) return { ...settings.manualGoal, kind: "limit" };
  return settings.goal ?? defaultGoal();
}

function memoryMaterialiseSnapshot(
  localDate: string,
  goal: Omit<TargetSnapshot, "date">,
): TargetSnapshot {
  const store = getStore();
  const existing = store.snapshots.find((s) => s.date === localDate);
  if (existing) return existing;
  const snapshot: TargetSnapshot = { date: localDate, ...goal };
  store.snapshots.push(snapshot);
  return snapshot;
}

function memoryCreateEntry(input: EntryInput): FoodEntry {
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
  memoryMaterialiseSnapshot(entry.localDate, memoryCurrentTarget());
  return entry;
}

function memorySetGoalForDate(
  localDate: string,
  goal: Omit<TargetSnapshot, "date">,
): TargetSnapshot {
  const store = getStore();
  const known = [
    ...store.snapshots.map((s) => s.date),
    ...store.entries.map((e) => e.localDate),
    localDate,
  ].sort();
  let cursor = known[0];
  let guard = 0;
  const previous = memoryCurrentTarget();
  while (cursor < localDate && guard++ < 4000) {
    memoryMaterialiseSnapshot(cursor, previous);
    cursor = shiftLocalDate(cursor, 1);
  }
  const snapshot: TargetSnapshot = { date: localDate, ...goal };
  const idx = store.snapshots.findIndex((s) => s.date === localDate);
  if (idx >= 0) store.snapshots[idx] = snapshot;
  else store.snapshots.push(snapshot);
  store.settings.goal = goal;
  return snapshot;
}

function memoryUpdateSettings(patch: Partial<AppSettings>): AppSettings {
  const settings = getStore().settings;
  Object.assign(settings, patch);
  return memoryGetSettings();
}

function createMemoryBackend(): PersistenceBackend {
  return {
    async listEntries(localDate) {
      return getStore()
        .entries.filter((e) => e.localDate === localDate && !e.deletedAt)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async listEntriesInRange(startDate, endDate) {
      return getStore()
        .entries.filter(
          (e) => !e.deletedAt && e.localDate >= startDate && e.localDate <= endDate,
        )
        .sort(
          (a, b) =>
            a.localDate.localeCompare(b.localDate) ||
            a.createdAt.localeCompare(b.createdAt),
        );
    },
    async listSnapshotsInRange(startDate, endDate) {
      return getStore()
        .snapshots.filter((s) => s.date >= startDate && s.date <= endDate)
        .sort((a, b) => a.date.localeCompare(b.date));
    },
    async listDailyLogTotals() {
      const totals = new Map<string, number>();
      for (const entry of getStore().entries) {
        if (entry.deletedAt) continue;
        totals.set(entry.localDate, (totals.get(entry.localDate) ?? 0) + entry.kcal);
      }
      return [...totals.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([localDate, kcal]) => ({ localDate, kcal }));
    },
    async listRecentEntries(limit = RECENT_ENTRIES_CAP) {
      const requested =
        typeof limit === "number" && Number.isFinite(limit) ? Math.floor(limit) : RECENT_ENTRIES_CAP;
      const cap = Math.max(0, Math.min(requested, RECENT_ENTRIES_CAP));
      return getStore()
        .entries.filter((e) => !e.deletedAt)
        .sort(
          (a, b) =>
            b.localDate.localeCompare(a.localDate) ||
            b.createdAt.localeCompare(a.createdAt),
        )
        .slice(0, cap);
    },
    async createEntry(input) {
      return memoryCreateEntry(input);
    },
    async createEntriesSubmission(inputs) {
      if (inputs.length === 0) return [];
      const groupId = inputs.length > 1 ? newId() : null;
      const now = new Date().toISOString();
      const entries: FoodEntry[] = inputs.map((input) => ({
        id: newId(),
        groupId,
        localDate: input.localDate,
        createdAt: now,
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
      }));
      const saved = entries.map((entry) => ({ ...entry }));
      getStore().entries.push(...saved);
      // Materialise the target snapshot once per date for the whole batch.
      for (const date of new Set(saved.map((entry) => entry.localDate))) {
        memoryMaterialiseSnapshot(date, memoryCurrentTarget());
      }
      return saved;
    },
    async currentTarget() {
      return memoryCurrentTarget();
    },
    async materialiseSnapshot(localDate, goal) {
      return memoryMaterialiseSnapshot(localDate, goal);
    },
    async resolveStoredTarget(localDate) {
      const existing = getStore().snapshots.find((s) => s.date === localDate);
      if (existing) return existing;
      return memoryMaterialiseSnapshot(localDate, memoryCurrentTarget());
    },
    async getEntryById(id) {
      return getStore().entries.find((e) => e.id === id && !e.deletedAt) ?? null;
    },
    async updateEntry(id, patch) {
      const entry = getStore().entries.find((e) => e.id === id);
      if (!entry) return null;
      Object.assign(entry, patch);
      return entry;
    },
    async softDeleteEntry(id) {
      const entry = getStore().entries.find((e) => e.id === id);
      if (!entry) return false;
      entry.deletedAt = new Date().toISOString();
      return true;
    },
    async restoreEntry(id) {
      const entry = getStore().entries.find((e) => e.id === id);
      if (!entry) return false;
      entry.deletedAt = null;
      return true;
    },
    async getSettings() {
      return memoryGetSettings();
    },
    async updateSettings(patch) {
      return memoryUpdateSettings(patch);
    },
    async setGoalForDate(localDate, goal) {
      return memorySetGoalForDate(localDate, goal);
    },
    async applyManualOverride(localDate, input) {
      const snapshot = memorySetGoalForDate(localDate, { ...input, kind: "limit" });
      getStore().settings.manualGoal = input;
      return snapshot;
    },
    async listSnapshots() {
      return [...getStore().snapshots];
    },
    async savePantryItem(input) {
      const norm = normalizePantryInput(input);
      const store = getStore();
      const existing = norm.barcode
        ? store.pantryItems.find((item) => item.barcode === norm.barcode)
        : undefined;
      const now = new Date().toISOString();
      if (existing) {
        Object.assign(existing, { ...norm, updatedAt: now });
        return existing;
      }
      const item: PantryItem = {
        id: newId(),
        ...norm,
        createdAt: now,
        updatedAt: now,
      };
      store.pantryItems.push(item);
      return item;
    },
    async listPantryItems() {
      return [...getStore().pantryItems];
    },
    async findPantryItemByBarcode(barcode) {
      const needle = barcode.trim();
      if (!needle) return null;
      return getStore().pantryItems.find((item) => item.barcode === needle) ?? null;
    },
    async saveFavoriteMeal(input) {
      const { name, items } = normalizeFavoriteInput(input);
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
    },
    async listFavoriteMeals() {
      return [...getStore().favoriteMeals].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
    },
    async deleteFavoriteMeal(id) {
      const store = getStore();
      const idx = store.favoriteMeals.findIndex((f) => f.id === id);
      if (idx < 0) return false;
      store.favoriteMeals.splice(idx, 1);
      return true;
    },
    async deletePantryItem(id) {
      const store = getStore();
      const idx = store.pantryItems.findIndex((item) => item.id === id);
      if (idx < 0) return false;
      store.pantryItems.splice(idx, 1);
      return true;
    },
    async saveWeightCheckIn(input) {
      const norm = normalizeWeightInput(input);
      const store = getStore();
      const now = new Date().toISOString();
      const existing = store.weightCheckIns.find((w) => w.localDate === norm.localDate);
      if (existing) {
        existing.weightKg = norm.weightKg;
        existing.note = norm.note;
        existing.updatedAt = now;
        return existing;
      }
      const record: WeightCheckIn = {
        id: newId(),
        localDate: norm.localDate,
        weightKg: norm.weightKg,
        note: norm.note,
        createdAt: now,
        updatedAt: now,
      };
      store.weightCheckIns.push(record);
      return record;
    },
    async listWeightCheckIns() {
      return [...getStore().weightCheckIns].sort((a, b) =>
        a.localDate.localeCompare(b.localDate),
      );
    },
    async deleteWeightCheckIn(id) {
      const store = getStore();
      const idx = store.weightCheckIns.findIndex((w) => w.id === id);
      if (idx < 0) return false;
      store.weightCheckIns.splice(idx, 1);
      return true;
    },
    async listAllEntries() {
      return getStore()
        .entries.filter((e) => !e.deletedAt)
        .sort(
          (a, b) =>
            a.localDate.localeCompare(b.localDate) ||
            a.createdAt.localeCompare(b.createdAt),
        );
    },
    async listCardioSessions(localDate) {
      return getStore()
        .cardioSessions.filter((session) => session.localDate === localDate)
        .sort(sortCardioByCreated)
        .map((session) => ({ ...session }));
    },
    async listAllCardioSessions() {
      return getStore()
        .cardioSessions.slice()
        .sort(sortCardioChronological)
        .map((session) => ({ ...session }));
    },
    async createCardioSession(input) {
      const norm = normalizeCardioSessionInput(input);
      const session: CardioSession = {
        id: newId(),
        localDate: norm.localDate,
        createdAt: new Date().toISOString(),
        machine: norm.machine,
        durationMin: norm.durationMin,
        ageYears: norm.ageYears,
        weightKg: norm.weightKg,
        kcal: norm.kcal,
        resistanceLevel: norm.resistanceLevel,
        cadenceRpm: norm.cadenceRpm,
        inclineDeg: norm.inclineDeg,
        speedKmh: norm.speedKmh,
        distanceKm: norm.distanceKm,
      };
      getStore().cardioSessions.push(session);
      return { ...session };
    },
    async updateCardioSession(id, input) {
      const norm = normalizeCardioSessionInput(input);
      const store = getStore();
      const existing = store.cardioSessions.find((session) => session.id === id);
      if (!existing) return null;
      existing.machine = norm.machine;
      existing.durationMin = norm.durationMin;
      existing.ageYears = norm.ageYears;
      existing.weightKg = norm.weightKg;
      existing.kcal = norm.kcal;
      existing.resistanceLevel = norm.resistanceLevel;
      existing.cadenceRpm = norm.cadenceRpm;
      existing.inclineDeg = norm.inclineDeg;
      existing.speedKmh = norm.speedKmh;
      existing.distanceKm = norm.distanceKm;
      return { ...existing };
    },
    async deleteCardioSession(id) {
      const store = getStore();
      const idx = store.cardioSessions.findIndex((session) => session.id === id);
      if (idx < 0) return false;
      store.cardioSessions.splice(idx, 1);
      return true;
    },
    async saveSessionRecord(record) {
      getStore().sessions.set(record.tokenHash, {
        tokenHash: record.tokenHash,
        createdAt: record.createdAt,
        lastUsedAt: record.lastUsedAt,
        expiresAt: record.expiresAt,
      });
    },
    async getSessionRecord(tokenHash) {
      return getStore().sessions.get(tokenHash) ?? null;
    },
    async updateSessionRecord(tokenHash, patch) {
      const record = getStore().sessions.get(tokenHash);
      if (!record) return null;
      if (patch.createdAt !== undefined) record.createdAt = patch.createdAt;
      if (patch.lastUsedAt !== undefined) record.lastUsedAt = patch.lastUsedAt;
      if (patch.expiresAt !== undefined) record.expiresAt = patch.expiresAt;
      return record;
    },
    async deleteSessionRecord(tokenHash) {
      return getStore().sessions.delete(tokenHash);
    },
    async deleteAllSessionRecords() {
      getStore().sessions.clear();
    },
    async cleanupExpiredSessionRecords(nowMs) {
      const sessions = getStore().sessions;
      let removed = 0;
      for (const [key, record] of sessions) {
        if (nowMs >= record.expiresAt) {
          sessions.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
  };
}

// ---------------------------------------------------------------------------
// Shared input validation/normalization.

function pantryNumber(value: unknown, field: string, positive = false): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Pantry field "${field}" must be a finite number.`);
  }
  if (positive ? value <= 0 : value < 0) {
    throw new Error(`Pantry field "${field}" must be ${positive ? "positive" : "non-negative"}.`);
  }
  return value;
}

function normalizePantryInput(input: PantryItemInput) {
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
  return {
    name,
    brand,
    barcode,
    kcalPer100g,
    proteinPer100g,
    carbsPer100g,
    fatPer100g,
    defaultServingGrams,
    assumptionNote,
  };
}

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

function normalizeFavoriteInput(input: FavoriteMealInput): {
  name: string;
  items: FavoriteMealItem[];
} {
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  if (!name) throw new Error("Favorite name must be non-empty.");
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error("Favorite must contain at least one item.");
  }
  return { name, items: input.items.map(normalizeFavoriteItem) };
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

function normalizeWeightInput(input: {
  localDate: string;
  weightKg: number;
  note?: string | null;
}): { localDate: string; weightKg: number; note: string | null } {
  const localDate = typeof input.localDate === "string" ? input.localDate : "";
  if (!isValidLocalDate(localDate)) {
    throw new Error("Weight check-in localDate must be a valid YYYY-MM-DD date.");
  }
  if (
    typeof input.weightKg !== "number" ||
    !Number.isFinite(input.weightKg) ||
    input.weightKg <= 0
  ) {
    throw new Error("Weight check-in weightKg must be a positive number.");
  }
  const note =
    typeof input.note === "string" && input.note.trim() ? input.note.trim() : null;
  return { localDate, weightKg: input.weightKg, note };
}

function cardioPositiveNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`Cardio field "${field}" must be a finite positive number.`);
  }
  return value;
}

function cardioOptionalPositive(value: unknown, field: string): number | null {
  if (value === null || value === undefined) return null;
  return cardioPositiveNumber(value, field);
}

function normalizeCardioSessionInput(input: CardioSessionInput): {
  localDate: string;
  machine: CardioMachine;
  durationMin: number;
  ageYears: number;
  weightKg: number;
  kcal: number;
  resistanceLevel: number | null;
  cadenceRpm: number | null;
  inclineDeg: number | null;
  speedKmh: number | null;
  distanceKm: number | null;
} {
  if (!input || typeof input !== "object") {
    throw new Error("Cardio session input must be an object.");
  }
  const localDate = typeof input.localDate === "string" ? input.localDate : "";
  if (!isValidLocalDate(localDate)) {
    throw new Error("Cardio localDate must be a valid YYYY-MM-DD date.");
  }
  const machine = input.machine;
  if (machine !== "bike" && machine !== "treadmill") {
    throw new Error('Cardio machine must be "bike" or "treadmill".');
  }
  const durationMin = cardioPositiveNumber(input.durationMin, "durationMin");
  const ageYears = cardioPositiveNumber(input.ageYears, "ageYears");
  const weightKg = cardioPositiveNumber(input.weightKg, "weightKg");

  if (machine === "bike") {
    if (
      (input.inclineDeg !== null && input.inclineDeg !== undefined) ||
      (input.speedKmh !== null && input.speedKmh !== undefined) ||
      (input.distanceKm !== null && input.distanceKm !== undefined)
    ) {
      throw new Error("Bike cardio sessions cannot include treadmill fields.");
    }
    if (typeof input.resistanceLevel !== "number" || !Number.isFinite(input.resistanceLevel)) {
      throw new Error("Bike resistanceLevel must be an integer between 1 and 25.");
    }
    if (
      !Number.isInteger(input.resistanceLevel) ||
      input.resistanceLevel < 1 ||
      input.resistanceLevel > 25
    ) {
      throw new Error("Bike resistanceLevel must be an integer between 1 and 25.");
    }
    const cadenceRpm = cardioOptionalPositive(input.cadenceRpm, "cadenceRpm");
    const kcal = calculateCardioKcal({
      machine: "bike",
      durationMin,
      ageYears,
      weightKg,
      resistanceLevel: input.resistanceLevel,
      cadenceRpm,
    });
    return {
      localDate,
      machine,
      durationMin,
      ageYears,
      weightKg,
      kcal,
      resistanceLevel: input.resistanceLevel,
      cadenceRpm,
      inclineDeg: null,
      speedKmh: null,
      distanceKm: null,
    };
  }

  if (
    (input.resistanceLevel !== null && input.resistanceLevel !== undefined) ||
    (input.cadenceRpm !== null && input.cadenceRpm !== undefined)
  ) {
    throw new Error("Treadmill cardio sessions cannot include bike fields.");
  }
  if (typeof input.inclineDeg !== "number" || !Number.isFinite(input.inclineDeg)) {
    throw new Error("Treadmill inclineDeg must be a finite number between 0 and 15.");
  }
  if (input.inclineDeg < 0 || input.inclineDeg > 15) {
    throw new Error("Treadmill inclineDeg must be between 0 and 15 degrees.");
  }
  const speedKmh = cardioPositiveNumber(input.speedKmh, "speedKmh");
  const distanceKm = cardioOptionalPositive(input.distanceKm, "distanceKm");
  const kcal = calculateCardioKcal({
    machine: "treadmill",
    durationMin,
    ageYears,
    weightKg,
    inclineDeg: input.inclineDeg,
    speedKmh,
    distanceKm,
  });
  return {
    localDate,
    machine,
    durationMin,
    ageYears,
    weightKg,
    kcal,
    resistanceLevel: null,
    cadenceRpm: null,
    inclineDeg: input.inclineDeg,
    speedKmh,
    distanceKm,
  };
}

function sortCardioByCreated(a: CardioSession, b: CardioSession): number {
  return (
    a.createdAt.localeCompare(b.createdAt) ||
    a.id.localeCompare(b.id)
  );
}

function sortCardioChronological(a: CardioSession, b: CardioSession): number {
  return (
    a.localDate.localeCompare(b.localDate) ||
    sortCardioByCreated(a, b)
  );
}

// ---------------------------------------------------------------------------
// Zero-dependency PostgREST fetch backend (P5-AC-2, U1).

function num(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function rowToCardioSession(row: Record<string, unknown>): CardioSession {
  const machine: CardioMachine = row.machine === "treadmill" ? "treadmill" : "bike";
  const nullableNum = (value: unknown): number | null =>
    value === null || value === undefined ? null : num(value);
  return {
    id: String(row.id ?? ""),
    localDate: String(row.local_date ?? ""),
    createdAt: String(row.created_at ?? ""),
    machine,
    durationMin: num(row.duration_min),
    ageYears: num(row.age_years),
    weightKg: num(row.weight_kg),
    kcal: num(row.kcal),
    resistanceLevel: nullableNum(row.resistance_level),
    cadenceRpm: nullableNum(row.cadence_rpm),
    inclineDeg: nullableNum(row.incline_deg),
    speedKmh: nullableNum(row.speed_kmh),
    distanceKm: nullableNum(row.distance_km),
  };
}

function cardioSessionToRow(session: CardioSession): Record<string, unknown> {
  return {
    id: session.id,
    local_date: session.localDate,
    created_at: session.createdAt,
    machine: session.machine,
    duration_min: session.durationMin,
    age_years: session.ageYears,
    weight_kg: session.weightKg,
    kcal: session.kcal,
    resistance_level: session.resistanceLevel,
    cadence_rpm: session.cadenceRpm,
    incline_deg: session.inclineDeg,
    speed_kmh: session.speedKmh,
    distance_km: session.distanceKm,
  };
}

function cardioPatchToRow(
  norm: ReturnType<typeof normalizeCardioSessionInput>,
): Record<string, unknown> {
  return {
    machine: norm.machine,
    duration_min: norm.durationMin,
    age_years: norm.ageYears,
    weight_kg: norm.weightKg,
    kcal: norm.kcal,
    resistance_level: norm.resistanceLevel,
    cadence_rpm: norm.cadenceRpm,
    incline_deg: norm.inclineDeg,
    speed_kmh: norm.speedKmh,
    distance_km: norm.distanceKm,
  };
}

function rowToEntry(row: Record<string, unknown>): FoodEntry {
  return {
    id: String(row.id ?? ""),
    groupId: row.group_id === null || row.group_id === undefined ? null : String(row.group_id),
    localDate: String(row.local_date ?? ""),
    createdAt: String(row.created_at ?? ""),
    name: String(row.name ?? ""),
    kcal: num(row.kcal),
    proteinG: num(row.protein_g),
    carbsG: num(row.carbs_g),
    fatG: num(row.fat_g),
    grams: row.grams === null || row.grams === undefined ? null : num(row.grams),
    quantity: row.quantity === null || row.quantity === undefined ? null : num(row.quantity),
    unit: nullableString(row.unit),
    assumptionNote: nullableString(row.assumption_note),
    deletedAt: nullableString(row.deleted_at),
  };
}

function entryToRow(entry: FoodEntry): Record<string, unknown> {
  return {
    id: entry.id,
    group_id: entry.groupId,
    local_date: entry.localDate,
    created_at: entry.createdAt,
    name: entry.name,
    kcal: entry.kcal,
    protein_g: entry.proteinG,
    carbs_g: entry.carbsG,
    fat_g: entry.fatG,
    grams: entry.grams,
    quantity: entry.quantity,
    unit: entry.unit,
    assumption_note: entry.assumptionNote,
    deleted_at: entry.deletedAt,
  };
}

function entryPatchToRow(
  patch: Partial<
    Pick<
      FoodEntry,
      "name" | "kcal" | "proteinG" | "carbsG" | "fatG" | "grams" | "quantity" | "unit" | "assumptionNote"
    >
  >,
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  const map: Array<[keyof typeof patch, string]> = [
    ["name", "name"],
    ["kcal", "kcal"],
    ["proteinG", "protein_g"],
    ["carbsG", "carbs_g"],
    ["fatG", "fat_g"],
    ["grams", "grams"],
    ["quantity", "quantity"],
    ["unit", "unit"],
    ["assumptionNote", "assumption_note"],
  ];
  for (const [key, column] of map) {
    if (patch[key] !== undefined) row[column] = patch[key];
  }
  return row;
}

function rowToSnapshot(row: Record<string, unknown>): TargetSnapshot {
  return {
    date: String(row.local_date ?? ""),
    kcal: num(row.kcal),
    proteinG: num(row.protein_g),
    carbsG: num(row.carbs_g),
    fatG: num(row.fat_g),
    kind: row.kind === "surplus" ? "surplus" : "limit",
  };
}

function snapshotToRow(
  localDate: string,
  goal: Omit<TargetSnapshot, "date">,
): Record<string, unknown> {
  return {
    local_date: localDate,
    kcal: goal.kcal,
    protein_g: goal.proteinG,
    carbs_g: goal.carbsG,
    fat_g: goal.fatG,
    kind: goal.kind,
  };
}

function rowToSettings(row: Record<string, unknown>): AppSettings {
  const defaults = defaultSettings();
  const rawAi =
    row.ai_settings && typeof row.ai_settings === "object"
      ? (row.ai_settings as Partial<AiSettings>)
      : {};
  const rawFood =
    row.food_defaults && typeof row.food_defaults === "object"
      ? (row.food_defaults as Partial<AppSettings["foodDefaults"]>)
      : {};
  const hasGoal = row.goal_kcal !== null && row.goal_kcal !== undefined;
  return {
    foodDefaults: {
      meatVegDefault:
        rawFood.meatVegDefault === "cooked" || rawFood.meatVegDefault === "raw"
          ? rawFood.meatVegDefault
          : defaults.foodDefaults.meatVegDefault,
      riceDefault:
        rawFood.riceDefault === "cooked" || rawFood.riceDefault === "raw"
          ? rawFood.riceDefault
          : defaults.foodDefaults.riceDefault,
      extraRules:
        typeof rawFood.extraRules === "string"
          ? rawFood.extraRules
          : defaults.foodDefaults.extraRules,
    },
    aiSettings: {
      primaryProvider:
        rawAi.primaryProvider === "opencode_go" || rawAi.primaryProvider === "openrouter"
          ? rawAi.primaryProvider
          : null,
      opencodeGoModel:
        typeof rawAi.opencodeGoModel === "string" ? rawAi.opencodeGoModel : "",
      openrouterModel:
        typeof rawAi.openrouterModel === "string" ? rawAi.openrouterModel : "",
    },
    theme:
      row.theme === "light" || row.theme === "dark" || row.theme === "system"
        ? row.theme
        : defaults.theme,
    goal: hasGoal
      ? {
          kcal: num(row.goal_kcal),
          proteinG: num(row.goal_protein_g),
          carbsG: num(row.goal_carbs_g),
          fatG: num(row.goal_fat_g),
          kind: row.goal_kind === "surplus" ? "surplus" : "limit",
        }
      : defaults.goal,
    manualGoal:
      row.manual_goal && typeof row.manual_goal === "object"
        ? (row.manual_goal as AppSettings["manualGoal"])
        : null,
    tdeeProfile:
      row.tdee_profile && typeof row.tdee_profile === "object"
        ? (row.tdee_profile as TdeeProfile)
        : null,
    tdeeGoalSelection:
      row.tdee_goal_selection && typeof row.tdee_goal_selection === "object"
        ? (row.tdee_goal_selection as GoalSelection)
        : null,
    autoRecalcTdee: row.auto_recalc_tdee === true,
    passcodeHash: nullableString(row.passcode_hash),
  };
}

function settingsPatchToRow(patch: Partial<AppSettings>): Record<string, unknown> {
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.foodDefaults !== undefined) row.food_defaults = patch.foodDefaults;
  if (patch.aiSettings !== undefined) row.ai_settings = patch.aiSettings;
  if (patch.theme !== undefined) row.theme = patch.theme;
  if (patch.goal !== undefined) {
    row.goal_kcal = patch.goal?.kcal ?? null;
    row.goal_protein_g = patch.goal?.proteinG ?? null;
    row.goal_carbs_g = patch.goal?.carbsG ?? null;
    row.goal_fat_g = patch.goal?.fatG ?? null;
    row.goal_kind = patch.goal?.kind ?? null;
  }
  if (patch.manualGoal !== undefined) row.manual_goal = patch.manualGoal;
  if (patch.passcodeHash !== undefined) row.passcode_hash = patch.passcodeHash;
  if (patch.tdeeProfile !== undefined) row.tdee_profile = patch.tdeeProfile;
  if (patch.tdeeGoalSelection !== undefined) {
    row.tdee_goal_selection = patch.tdeeGoalSelection;
  }
  if (patch.autoRecalcTdee !== undefined) row.auto_recalc_tdee = patch.autoRecalcTdee;
  return row;
}

function rowToPantryItem(row: Record<string, unknown>): PantryItem {
  return {
    id: String(row.id ?? ""),
    name: String(row.name ?? ""),
    brand: nullableString(row.brand),
    barcode: nullableString(row.barcode),
    kcalPer100g: num(row.kcal_per_100g),
    proteinPer100g: num(row.protein_per_100g),
    carbsPer100g: num(row.carbs_per_100g),
    fatPer100g: num(row.fat_per_100g),
    defaultServingGrams: num(row.default_serving_grams),
    assumptionNote: nullableString(row.assumption_note),
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
}

function pantryToRow(item: PantryItem): Record<string, unknown> {
  return {
    id: item.id,
    name: item.name,
    brand: item.brand,
    barcode: item.barcode,
    kcal_per_100g: item.kcalPer100g,
    protein_per_100g: item.proteinPer100g,
    carbs_per_100g: item.carbsPer100g,
    fat_per_100g: item.fatPer100g,
    default_serving_grams: item.defaultServingGrams,
    assumption_note: item.assumptionNote,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  };
}

function rowToFavoriteMeal(row: Record<string, unknown>): FavoriteMeal {
  const items = Array.isArray(row.items) ? (row.items as FavoriteMealItem[]) : [];
  return {
    id: String(row.id ?? ""),
    name: String(row.name ?? ""),
    kind: row.kind === "group" ? "group" : "single",
    items,
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
}

function rowToWeightCheckIn(row: Record<string, unknown>): WeightCheckIn {
  return {
    id: String(row.id ?? ""),
    localDate: String(row.local_date ?? ""),
    weightKg: num(row.weight_kg),
    note: nullableString(row.note),
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
}

function toMs(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function rowToSessionRecord(row: Record<string, unknown>): SessionRecord {
  return {
    tokenHash: String(row.token_hash ?? ""),
    createdAt: toMs(row.created_at),
    lastUsedAt: toMs(row.last_used_at),
    expiresAt: toMs(row.expires_at),
  };
}

function sessionRecordToRow(record: SessionRecord): Record<string, unknown> {
  return {
    token_hash: record.tokenHash,
    created_at: new Date(record.createdAt).toISOString(),
    last_used_at: new Date(record.lastUsedAt).toISOString(),
    expires_at: new Date(record.expiresAt).toISOString(),
  };
}

function sessionPatchToRow(
  patch: Partial<Omit<SessionRecord, "tokenHash">>,
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (patch.createdAt !== undefined) {
    row.created_at = new Date(patch.createdAt).toISOString();
  }
  if (patch.lastUsedAt !== undefined) {
    row.last_used_at = new Date(patch.lastUsedAt).toISOString();
  }
  if (patch.expiresAt !== undefined) {
    row.expires_at = new Date(patch.expiresAt).toISOString();
  }
  return row;
}

function redactSecret(text: string, secretKey: string): string {
  if (!secretKey) return text;
  return text.split(secretKey).join("[redacted]");
}

function createPostgrestBackend({
  supabaseUrl,
  serviceKey,
  fetchImpl,
}: {
  supabaseUrl: string;
  serviceKey: string;
  fetchImpl: typeof fetch;
}): PersistenceBackend {
  const base = `${supabaseUrl.replace(/\/+$/, "")}/rest/v1`;

  async function request(
    table: string,
    options: {
      method?: "GET" | "POST" | "PATCH" | "DELETE";
      query?: Record<string, string | string[]>;
      body?: unknown;
      prefer?: string;
    } = {},
  ): Promise<unknown> {
    const method = options.method ?? "GET";
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options.query ?? {})) {
      const values = Array.isArray(value) ? value : [value];
      for (const item of values) params.append(key, item);
    }
    const qs = params.toString();
    const url = `${base}/${table}${qs ? `?${qs}` : ""}`;
    const headers: Record<string, string> = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    };
    if (method === "POST" || method === "PATCH") {
      headers["Content-Type"] = "application/json";
    }
    if (options.prefer) headers["Prefer"] = options.prefer;
    const init: RequestInit = { method, headers };
    if (options.body !== undefined) init.body = JSON.stringify(options.body);

    let res: Response;
    try {
      res = await fetchImpl(url, init);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(
        `PostgREST ${method} ${table} network error: ${redactSecret(message, serviceKey)}`,
      );
    }
    let text = "";
    try {
      text = await res.text();
    } catch {
      text = "";
    }
    if (!res.ok) {
      let detail = text;
      try {
        const parsed = JSON.parse(text) as { message?: unknown };
        if (parsed && typeof parsed.message === "string") detail = parsed.message;
      } catch {
        // keep raw text detail
      }
      const safeDetail = redactSecret(detail, serviceKey).slice(0, 200);
      throw new Error(
        `PostgREST ${method} ${table} failed with HTTP ${res.status}${safeDetail ? `: ${safeDetail}` : ""}`,
      );
    }
    if (!text) return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new Error(`PostgREST ${method} ${table} returned invalid JSON.`);
    }
  }

  function rowsOf(result: unknown): Array<Record<string, unknown>> {
    if (Array.isArray(result)) {
      return result.filter(
        (row): row is Record<string, unknown> => Boolean(row) && typeof row === "object",
      );
    }
    if (result && typeof result === "object") {
      return [result as Record<string, unknown>];
    }
    return [];
  }

  async function getSettingsRow(): Promise<AppSettings> {
    const result = await request("settings", {
      query: { id: "eq.true", limit: "1" },
    });
    const row = rowsOf(result)[0];
    return row ? rowToSettings(row) : defaultSettings();
  }

  async function updateSettingsRow(patch: Partial<AppSettings>): Promise<AppSettings> {
    const row = settingsPatchToRow(patch);
    const result = await request("settings", {
      method: "PATCH",
      query: { id: "eq.true" },
      body: row,
      prefer: "return=representation",
    });
    const updated = rowsOf(result)[0];
    return updated ? rowToSettings(updated) : await getSettingsRow();
  }

  async function currentTargetRow(): Promise<Omit<TargetSnapshot, "date">> {
    const settings = await getSettingsRow();
    if (settings.manualGoal) return { ...settings.manualGoal, kind: "limit" };
    return settings.goal ?? defaultGoal();
  }

  async function materialiseSnapshotRow(
    localDate: string,
    goal: Omit<TargetSnapshot, "date">,
  ): Promise<TargetSnapshot> {
    const existing = rowsOf(
      await request("target_snapshots", {
        query: { local_date: `eq.${localDate}`, limit: "1" },
      }),
    )[0];
    if (existing) return rowToSnapshot(existing);
    const body = snapshotToRow(localDate, goal);
    const result = await request("target_snapshots", {
      method: "POST",
      body,
      prefer: "return=representation",
    });
    const inserted = rowsOf(result)[0];
    return inserted ? rowToSnapshot(inserted) : { date: localDate, ...goal };
  }

  async function listAllEntriesIncludingDeleted(): Promise<FoodEntry[]> {
    const result = await request("entries", { query: {} });
    return rowsOf(result).map(rowToEntry);
  }

  async function listSnapshotsRow(): Promise<TargetSnapshot[]> {
    const result = await request("target_snapshots", { query: {} });
    return rowsOf(result)
      .map(rowToSnapshot)
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  async function findPantryByBarcodeRow(barcode: string): Promise<PantryItem | null> {
    const needle = barcode.trim();
    if (!needle) return null;
    const result = await request("pantry_items", {
      query: { barcode: `eq.${needle}`, limit: "1" },
    });
    const row = rowsOf(result)[0];
    return row ? rowToPantryItem(row) : null;
  }

  async function savePantryItemRow(input: PantryItemInput): Promise<PantryItem> {
    const norm = normalizePantryInput(input);
    const now = new Date().toISOString();
    if (norm.barcode) {
      const existing = await findPantryByBarcodeRow(norm.barcode);
      if (existing) {
        const patch = {
          name: norm.name,
          brand: norm.brand,
          barcode: norm.barcode,
          kcal_per_100g: norm.kcalPer100g,
          protein_per_100g: norm.proteinPer100g,
          carbs_per_100g: norm.carbsPer100g,
          fat_per_100g: norm.fatPer100g,
          default_serving_grams: norm.defaultServingGrams,
          assumption_note: norm.assumptionNote,
          updated_at: now,
        };
        const result = await request("pantry_items", {
          method: "PATCH",
          query: { id: `eq.${existing.id}` },
          body: patch,
          prefer: "return=representation",
        });
        const updated = rowsOf(result)[0];
        return updated
          ? rowToPantryItem(updated)
          : { ...existing, ...norm, updatedAt: now };
      }
    }
    const item: PantryItem = {
      id: newId(),
      ...norm,
      createdAt: now,
      updatedAt: now,
    };
    const result = await request("pantry_items", {
      method: "POST",
      body: pantryToRow(item),
      prefer: "return=representation",
    });
    const inserted = rowsOf(result)[0];
    return inserted ? rowToPantryItem(inserted) : item;
  }

  async function setGoalForDateRow(
    localDate: string,
    goal: Omit<TargetSnapshot, "date">,
  ): Promise<TargetSnapshot> {
    const previous = await currentTargetRow();
    const snapshots = await listSnapshotsRow();
    const entries = await listAllEntriesIncludingDeleted();
    const known = [
      ...new Set([
        ...snapshots.map((s) => s.date),
        ...entries.map((e) => e.localDate),
        localDate,
      ]),
    ].sort();
    let cursor = known[0] ?? localDate;
    let guard = 0;
    while (cursor < localDate && guard++ < 4000) {
      await materialiseSnapshotRow(cursor, previous);
      cursor = shiftLocalDate(cursor, 1);
    }
    const body = snapshotToRow(localDate, goal);
    const result = await request("target_snapshots", {
      method: "POST",
      query: { on_conflict: "local_date" },
      body,
      prefer: "resolution=merge-duplicates,return=representation",
    });
    const savedRow = rowsOf(result)[0];
    await updateSettingsRow({ goal });
    return savedRow ? rowToSnapshot(savedRow) : { date: localDate, ...goal };
  }

  return {
    async listEntries(localDate) {
      const result = await request("entries", {
        query: {
          local_date: `eq.${localDate}`,
          deleted_at: "is.null",
          order: "created_at.asc",
        },
      });
      return rowsOf(result)
        .map(rowToEntry)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async listEntriesInRange(startDate, endDate) {
      const result = await request("entries", {
        query: {
          local_date: [`gte.${startDate}`, `lte.${endDate}`],
          deleted_at: "is.null",
          order: "local_date.asc,created_at.asc",
        },
      });
      return rowsOf(result)
        .map(rowToEntry)
        .sort(
          (a, b) =>
            a.localDate.localeCompare(b.localDate) ||
            a.createdAt.localeCompare(b.createdAt),
        );
    },
    async listSnapshotsInRange(startDate, endDate) {
      const result = await request("target_snapshots", {
        query: {
          local_date: [`gte.${startDate}`, `lte.${endDate}`],
          order: "local_date.asc",
        },
      });
      return rowsOf(result)
        .map(rowToSnapshot)
        .sort((a, b) => a.date.localeCompare(b.date));
    },
    async listDailyLogTotals() {
      const result = await request("entries", {
        query: {
          select: "local_date,kcal",
          deleted_at: "is.null",
          order: "local_date.asc",
        },
      });
      const totals = new Map<string, number>();
      for (const row of rowsOf(result)) {
        const localDate = String(row.local_date ?? "");
        totals.set(localDate, (totals.get(localDate) ?? 0) + num(row.kcal));
      }
      return [...totals.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([localDate, kcal]) => ({ localDate, kcal }));
    },
    async listRecentEntries(limit = RECENT_ENTRIES_CAP) {
      const requested =
        typeof limit === "number" && Number.isFinite(limit) ? Math.floor(limit) : RECENT_ENTRIES_CAP;
      const cap = Math.max(0, Math.min(requested, RECENT_ENTRIES_CAP));
      const result = await request("entries", {
        query: {
          deleted_at: "is.null",
          order: "local_date.desc,created_at.desc",
          limit: String(cap),
        },
      });
      return rowsOf(result)
        .map(rowToEntry)
        .sort(
          (a, b) =>
            b.localDate.localeCompare(a.localDate) ||
            b.createdAt.localeCompare(a.createdAt),
        )
        .slice(0, cap);
    },
    async createEntry(input) {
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
      const result = await request("entries", {
        method: "POST",
        body: entryToRow(entry),
        prefer: "return=representation",
      });
      const inserted = rowsOf(result)[0];
      const saved = inserted ? rowToEntry(inserted) : entry;
      await materialiseSnapshotRow(saved.localDate, await currentTargetRow());
      return saved;
    },
    async createEntriesSubmission(inputs) {
      if (inputs.length === 0) return [];
      const groupId = inputs.length > 1 ? newId() : null;
      const now = new Date().toISOString();
      const pendingEntries: FoodEntry[] = inputs.map((input) => ({
        id: newId(),
        groupId,
        localDate: input.localDate,
        createdAt: now,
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
      }));
      const inserted: FoodEntry[] = [];
      try {
        if (groupId) {
          await request("entry_groups", {
            method: "POST",
            body: {
              id: groupId,
              created_at: now,
              local_date: inputs[0].localDate,
              note: null,
            },
            prefer: "return=representation",
          });
        }
        // One batched insert for the whole submission (P7-AC-5).
        const result = await request("entries", {
          method: "POST",
          body: pendingEntries.map((entry) => entryToRow(entry)),
          prefer: "return=representation",
        });
        const rows = rowsOf(result);
        for (let i = 0; i < pendingEntries.length; i += 1) {
          inserted.push(rows[i] ? rowToEntry(rows[i]) : pendingEntries[i]);
        }
        // Resolve/materialise the day's snapshot once per submission/date.
        const goal = await currentTargetRow();
        for (const date of new Set(inserted.map((entry) => entry.localDate))) {
          await materialiseSnapshotRow(date, goal);
        }
        return inserted;
      } catch (err) {
        if (groupId) {
          await request("entries", {
            method: "DELETE",
            query: { group_id: `eq.${groupId}` },
            prefer: "return=representation",
          }).catch(() => undefined);
          await request("entry_groups", {
            method: "DELETE",
            query: { id: `eq.${groupId}` },
            prefer: "return=representation",
          }).catch(() => undefined);
        } else {
          for (const entry of inserted) {
            await request("entries", {
              method: "DELETE",
              query: { id: `eq.${entry.id}` },
              prefer: "return=representation",
            }).catch(() => undefined);
          }
        }
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(redactSecret(message, serviceKey));
      }
    },
    async currentTarget() {
      return currentTargetRow();
    },
    async materialiseSnapshot(localDate, goal) {
      return materialiseSnapshotRow(localDate, goal);
    },
    async resolveStoredTarget(localDate) {
      const existing = rowsOf(
        await request("target_snapshots", {
          query: { local_date: `eq.${localDate}`, limit: "1" },
        }),
      )[0];
      if (existing) return rowToSnapshot(existing);
      return materialiseSnapshotRow(localDate, await currentTargetRow());
    },
    async getEntryById(id) {
      const result = await request("entries", {
        query: { id: `eq.${id}`, deleted_at: "is.null", limit: "1" },
      });
      const row = rowsOf(result)[0];
      return row ? rowToEntry(row) : null;
    },
    async updateEntry(id, patch) {
      const result = await request("entries", {
        method: "PATCH",
        query: { id: `eq.${id}` },
        body: entryPatchToRow(patch),
        prefer: "return=representation",
      });
      const row = rowsOf(result)[0];
      return row ? rowToEntry(row) : null;
    },
    async softDeleteEntry(id) {
      const result = await request("entries", {
        method: "PATCH",
        query: { id: `eq.${id}` },
        body: { deleted_at: new Date().toISOString() },
        prefer: "return=representation",
      });
      return rowsOf(result).length > 0;
    },
    async restoreEntry(id) {
      const result = await request("entries", {
        method: "PATCH",
        query: { id: `eq.${id}` },
        body: { deleted_at: null },
        prefer: "return=representation",
      });
      return rowsOf(result).length > 0;
    },
    async getSettings() {
      return getSettingsRow();
    },
    async updateSettings(patch) {
      return updateSettingsRow(patch);
    },
    async setGoalForDate(localDate, goal) {
      return setGoalForDateRow(localDate, goal);
    },
    async applyManualOverride(localDate, input) {
      const snapshot = await setGoalForDateRow(localDate, { ...input, kind: "limit" });
      await updateSettingsRow({ manualGoal: input });
      return snapshot;
    },
    async listSnapshots() {
      return listSnapshotsRow();
    },
    async savePantryItem(input) {
      return savePantryItemRow(input);
    },
    async listPantryItems() {
      const result = await request("pantry_items", { query: {} });
      return rowsOf(result).map(rowToPantryItem);
    },
    async findPantryItemByBarcode(barcode) {
      return findPantryByBarcodeRow(barcode);
    },
    async saveFavoriteMeal(input) {
      const { name, items } = normalizeFavoriteInput(input);
      const now = new Date().toISOString();
      const favorite: FavoriteMeal = {
        id: newId(),
        name,
        kind: items.length > 1 ? "group" : "single",
        items,
        createdAt: now,
        updatedAt: now,
      };
      const result = await request("favorite_meals", {
        method: "POST",
        body: {
          id: favorite.id,
          name: favorite.name,
          kind: favorite.kind,
          items: favorite.items,
          created_at: favorite.createdAt,
          updated_at: favorite.updatedAt,
        },
        prefer: "return=representation",
      });
      const row = rowsOf(result)[0];
      return row ? rowToFavoriteMeal(row) : favorite;
    },
    async listFavoriteMeals() {
      const result = await request("favorite_meals", { query: {} });
      return rowsOf(result)
        .map(rowToFavoriteMeal)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async deleteFavoriteMeal(id) {
      const result = await request("favorite_meals", {
        method: "DELETE",
        query: { id: `eq.${id}` },
        prefer: "return=representation",
      });
      return rowsOf(result).length > 0;
    },
    async deletePantryItem(id) {
      const result = await request("pantry_items", {
        method: "DELETE",
        query: { id: `eq.${id}` },
        prefer: "return=representation",
      });
      return rowsOf(result).length > 0;
    },
    async saveWeightCheckIn(input) {
      const norm = normalizeWeightInput(input);
      const now = new Date().toISOString();
      const existingRow = rowsOf(
        await request("weight_checkins", {
          query: { local_date: `eq.${norm.localDate}`, limit: "1" },
        }),
      )[0];
      if (existingRow) {
        const existing = rowToWeightCheckIn(existingRow);
        const result = await request("weight_checkins", {
          method: "PATCH",
          query: { id: `eq.${existing.id}` },
          body: {
            local_date: norm.localDate,
            weight_kg: norm.weightKg,
            note: norm.note,
            updated_at: now,
          },
          prefer: "return=representation",
        });
        const row = rowsOf(result)[0];
        return row
          ? rowToWeightCheckIn(row)
          : { ...existing, weightKg: norm.weightKg, note: norm.note, updatedAt: now };
      }
      const record: WeightCheckIn = {
        id: newId(),
        localDate: norm.localDate,
        weightKg: norm.weightKg,
        note: norm.note,
        createdAt: now,
        updatedAt: now,
      };
      const result = await request("weight_checkins", {
        method: "POST",
        body: {
          id: record.id,
          local_date: record.localDate,
          weight_kg: record.weightKg,
          note: record.note,
          created_at: record.createdAt,
          updated_at: record.updatedAt,
        },
        prefer: "return=representation",
      });
      const row = rowsOf(result)[0];
      return row ? rowToWeightCheckIn(row) : record;
    },
    async listWeightCheckIns() {
      const result = await request("weight_checkins", { query: {} });
      return rowsOf(result)
        .map(rowToWeightCheckIn)
        .sort((a, b) => a.localDate.localeCompare(b.localDate));
    },
    async deleteWeightCheckIn(id) {
      const result = await request("weight_checkins", {
        method: "DELETE",
        query: { id: `eq.${id}` },
        prefer: "return=representation",
      });
      return rowsOf(result).length > 0;
    },
    async listAllEntries() {
      const result = await request("entries", {
        query: { deleted_at: "is.null" },
      });
      return rowsOf(result)
        .map(rowToEntry)
        .sort(
          (a, b) =>
            a.localDate.localeCompare(b.localDate) ||
            a.createdAt.localeCompare(b.createdAt),
        );
    },
    async saveSessionRecord(record) {
      await request("sessions", {
        method: "POST",
        query: { on_conflict: "token_hash" },
        body: sessionRecordToRow(record),
        prefer: "resolution=merge-duplicates,return=representation",
      });
    },
    async getSessionRecord(tokenHash) {
      const result = await request("sessions", {
        query: { token_hash: `eq.${tokenHash}`, limit: "1" },
      });
      const row = rowsOf(result)[0];
      return row ? rowToSessionRecord(row) : null;
    },
    async updateSessionRecord(tokenHash, patch) {
      const result = await request("sessions", {
        method: "PATCH",
        query: { token_hash: `eq.${tokenHash}` },
        body: sessionPatchToRow(patch),
        prefer: "return=representation",
      });
      const row = rowsOf(result)[0];
      return row ? rowToSessionRecord(row) : null;
    },
    async deleteSessionRecord(tokenHash) {
      const result = await request("sessions", {
        method: "DELETE",
        query: { token_hash: `eq.${tokenHash}` },
        prefer: "return=representation",
      });
      return rowsOf(result).length > 0;
    },
    async deleteAllSessionRecords() {
      await request("sessions", {
        method: "DELETE",
        query: { token_hash: "not.is.null" },
        prefer: "return=representation",
      });
    },
    async cleanupExpiredSessionRecords(nowMs) {
      const result = await request("sessions", {
        method: "DELETE",
        query: { expires_at: `lte.${new Date(nowMs).toISOString()}` },
        prefer: "return=representation",
      });
      return rowsOf(result).length;
    },
    async listCardioSessions(localDate) {
      const result = await request("cardio_sessions", {
        query: {
          local_date: `eq.${localDate}`,
          order: "created_at.asc,id.asc",
        },
      });
      return rowsOf(result).map(rowToCardioSession).sort(sortCardioByCreated);
    },
    async listAllCardioSessions() {
      const result = await request("cardio_sessions", {
        query: { order: "local_date.asc,created_at.asc,id.asc" },
      });
      return rowsOf(result).map(rowToCardioSession).sort(sortCardioChronological);
    },
    async createCardioSession(input) {
      const norm = normalizeCardioSessionInput(input);
      const session: CardioSession = {
        id: newId(),
        localDate: norm.localDate,
        createdAt: new Date().toISOString(),
        machine: norm.machine,
        durationMin: norm.durationMin,
        ageYears: norm.ageYears,
        weightKg: norm.weightKg,
        kcal: norm.kcal,
        resistanceLevel: norm.resistanceLevel,
        cadenceRpm: norm.cadenceRpm,
        inclineDeg: norm.inclineDeg,
        speedKmh: norm.speedKmh,
        distanceKm: norm.distanceKm,
      };
      const result = await request("cardio_sessions", {
        method: "POST",
        body: cardioSessionToRow(session),
        prefer: "return=representation",
      });
      const inserted = rowsOf(result)[0];
      return inserted ? rowToCardioSession(inserted) : session;
    },
    async updateCardioSession(id, input) {
      const norm = normalizeCardioSessionInput(input);
      const result = await request("cardio_sessions", {
        method: "PATCH",
        query: { id: `eq.${id}` },
        body: cardioPatchToRow(norm),
        prefer: "return=representation",
      });
      const updated = rowsOf(result)[0];
      return updated ? rowToCardioSession(updated) : null;
    },
    async deleteCardioSession(id) {
      const result = await request("cardio_sessions", {
        method: "DELETE",
        query: { id: `eq.${id}` },
        prefer: "return=representation",
      });
      return rowsOf(result).length > 0;
    },
  };
}

export function createPersistenceBackend({
  env = process.env,
  fetchImpl = fetch,
}: {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
} = {}): PersistenceBackend {
  const config = resolvePersistenceConfig(env);
  if (config.backend === "memory" || !config.supabaseUrl) {
    return createMemoryBackend();
  }
  const serviceKey =
    typeof env.SUPABASE_SERVICE_ROLE_KEY === "string"
      ? env.SUPABASE_SERVICE_ROLE_KEY.trim()
      : "";
  return createPostgrestBackend({
    supabaseUrl: config.supabaseUrl,
    serviceKey,
    fetchImpl,
  });
}
