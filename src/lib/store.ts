// Server-side async data store API (Phase 5, P5-T1).
//
// Delegates to src/lib/persistence.ts: the zero-dependency PostgREST fetch
// backend when both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are non-empty,
// otherwise the process-local in-memory fallback for offline dev/tests.
// In-memory state is volatile and is a development fallback only.

import {
  createPersistenceBackend,
  getStore,
  newId as generateId,
} from "./persistence.ts";
import type {
  AppSettings,
  CardioSession,
  CardioSessionInput,
  EntryInput,
  FavoriteMeal,
  FavoriteMealInput,
  FoodEntry,
  PantryItem,
  PantryItemInput,
  SessionRecord,
  WeightCheckIn,
} from "./persistence.ts";

export { getStore };
export type {
  AiSettings,
  AppSettings,
  CardioMachine,
  CardioSession,
  CardioSessionInput,
  EntryInput,
  FavoriteMeal,
  FavoriteMealInput,
  FavoriteMealItem,
  FoodEntry,
  PantryItem,
  PantryItemInput,
  PersistenceBackend,
  PersistenceConfig,
  SessionRecord,
  WeightCheckIn,
} from "./persistence.ts";
export { RECENT_ENTRIES_CAP, resolvePersistenceConfig } from "./persistence.ts";

export function newId(): string {
  return generateId();
}

function backend() {
  return createPersistenceBackend({ env: process.env });
}

export async function listEntries(localDate: string): Promise<FoodEntry[]> {
  return backend().listEntries(localDate);
}

export async function listEntriesInRange(
  startDate: string,
  endDate: string,
): Promise<FoodEntry[]> {
  return backend().listEntriesInRange(startDate, endDate);
}

export async function listSnapshotsInRange(startDate: string, endDate: string) {
  return backend().listSnapshotsInRange(startDate, endDate);
}

export async function listDailyLogTotals() {
  return backend().listDailyLogTotals();
}

export async function listRecentEntries(limit?: number): Promise<FoodEntry[]> {
  return backend().listRecentEntries(limit);
}

export async function createEntry(input: EntryInput): Promise<FoodEntry> {
  return backend().createEntry(input);
}

export async function createEntriesSubmission(inputs: EntryInput[]): Promise<FoodEntry[]> {
  return backend().createEntriesSubmission(inputs);
}

export async function currentTarget() {
  return backend().currentTarget();
}

export async function materialiseSnapshot(
  localDate: string,
  goal: Awaited<ReturnType<typeof currentTarget>>,
) {
  return backend().materialiseSnapshot(localDate, goal);
}

export async function resolveStoredTarget(localDate: string) {
  return backend().resolveStoredTarget(localDate);
}

export async function getEntryById(id: string): Promise<FoodEntry | null> {
  return backend().getEntryById(id);
}

export async function updateEntry(
  id: string,
  patch: Partial<
    Pick<
      FoodEntry,
      "name" | "kcal" | "proteinG" | "carbsG" | "fatG" | "grams" | "quantity" | "unit" | "assumptionNote"
    >
  >,
): Promise<FoodEntry | null> {
  return backend().updateEntry(id, patch);
}

export async function softDeleteEntry(id: string): Promise<boolean> {
  return backend().softDeleteEntry(id);
}

export async function restoreEntry(id: string): Promise<boolean> {
  return backend().restoreEntry(id);
}

export async function getSettings(): Promise<AppSettings> {
  return backend().getSettings();
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  return backend().updateSettings(patch);
}

export async function setGoalForDate(
  localDate: string,
  goal: Awaited<ReturnType<typeof currentTarget>>,
) {
  return backend().setGoalForDate(localDate, goal);
}

export async function applyManualOverride(
  localDate: string,
  input: { kcal: number; proteinG: number; carbsG: number; fatG: number },
) {
  return backend().applyManualOverride(localDate, input);
}

export async function listSnapshots() {
  return backend().listSnapshots();
}

export async function savePantryItem(input: PantryItemInput): Promise<PantryItem> {
  return backend().savePantryItem(input);
}

export async function listPantryItems(): Promise<PantryItem[]> {
  return backend().listPantryItems();
}

export async function findPantryItemByBarcode(barcode: string): Promise<PantryItem | null> {
  return backend().findPantryItemByBarcode(barcode);
}

export async function saveFavoriteMeal(input: FavoriteMealInput): Promise<FavoriteMeal> {
  return backend().saveFavoriteMeal(input);
}

export async function listFavoriteMeals(): Promise<FavoriteMeal[]> {
  return backend().listFavoriteMeals();
}

export async function deleteFavoriteMeal(id: string): Promise<boolean> {
  return backend().deleteFavoriteMeal(id);
}

export async function deletePantryItem(id: string): Promise<boolean> {
  return backend().deletePantryItem(id);
}

export async function saveWeightCheckIn(input: {
  localDate: string;
  weightKg: number;
  note?: string | null;
}): Promise<WeightCheckIn> {
  return backend().saveWeightCheckIn(input);
}

export async function listWeightCheckIns(): Promise<WeightCheckIn[]> {
  return backend().listWeightCheckIns();
}

export async function deleteWeightCheckIn(id: string): Promise<boolean> {
  return backend().deleteWeightCheckIn(id);
}

export async function listAllEntries(): Promise<FoodEntry[]> {
  return backend().listAllEntries();
}

export async function saveSessionRecord(record: SessionRecord): Promise<void> {
  return backend().saveSessionRecord(record);
}

export async function getSessionRecord(tokenHash: string): Promise<SessionRecord | null> {
  return backend().getSessionRecord(tokenHash);
}

export async function updateSessionRecord(
  tokenHash: string,
  patch: Partial<Omit<SessionRecord, "tokenHash">>,
): Promise<SessionRecord | null> {
  return backend().updateSessionRecord(tokenHash, patch);
}

export async function deleteSessionRecord(tokenHash: string): Promise<boolean> {
  return backend().deleteSessionRecord(tokenHash);
}

export async function deleteAllSessionRecords(): Promise<void> {
  return backend().deleteAllSessionRecords();
}

export async function cleanupExpiredSessionRecords(nowMs: number): Promise<number> {
  return backend().cleanupExpiredSessionRecords(nowMs);
}

export async function listCardioSessions(localDate: string): Promise<CardioSession[]> {
  return backend().listCardioSessions(localDate);
}

export async function listAllCardioSessions(): Promise<CardioSession[]> {
  return backend().listAllCardioSessions();
}

export async function createCardioSession(input: CardioSessionInput): Promise<CardioSession> {
  return backend().createCardioSession(input);
}

export async function updateCardioSession(
  id: string,
  input: CardioSessionInput,
): Promise<CardioSession | null> {
  return backend().updateCardioSession(id, input);
}

export async function deleteCardioSession(id: string): Promise<boolean> {
  return backend().deleteCardioSession(id);
}
