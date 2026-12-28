"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  checkPasscode,
  hashPasscode,
  revokeAllSessions,
  revokeSession,
  SESSION_COOKIE,
  sessionCookieOptions,
  validateSession,
} from "@/lib/auth";
import {
  applyManualOverride,
  createCardioSession,
  createEntriesSubmission,
  createEntry,
  deleteCardioSession,
  deleteFavoriteMeal,
  deletePantryItem,
  deleteWeightCheckIn,
  getEntryById,
  getSettings,
  listAllEntries,
  listFavoriteMeals,
  listPantryItems,
  listRecentEntries,
  listWeightCheckIns,
  restoreEntry,
  saveFavoriteMeal,
  savePantryItem,
  saveWeightCheckIn,
  setGoalForDate,
  softDeleteEntry,
  updateCardioSession,
  updateEntry,
  updateSettings,
  type AiSettings,
  type CardioSession,
  type CardioSessionInput,
  type EntryInput,
  type FavoriteMeal,
  type FavoriteMealInput,
  type FoodEntry,
  type PantryItem,
  type PantryItemInput,
  type WeightCheckIn,
} from "@/lib/store";
import {
  loadDashboardData,
  loadTrendsData,
  type DashboardMutationResult,
  type DashboardSnapshot,
} from "@/lib/dashboard-data";
import type { DayView, PublicSettings, TrendsData } from "@/lib/dashboard-data";
import { scaleByGrams, scaleByQuantity } from "@/lib/scaling";
import { localDateKey } from "@/lib/dates";
import {
  buildRelogEntriesFromFavorite,
  buildRelogEntriesFromPantry,
  buildRelogEntriesFromRecent,
  deriveRecentMeals,
  type RecentMeal,
} from "@/lib/favorites";
import { recalculateTdeeForWeight } from "@/lib/trends";
import type { GoalSelection, TdeeProfile } from "@/lib/tdee";

export type { DayView, PublicSettings, TrendsData } from "@/lib/dashboard-data";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function todayLocalDate(): string {
  return localDateKey(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
}

function resolveDeviceToday(candidate?: string): string {
  return candidate && ISO_DATE_RE.test(candidate) ? candidate : todayLocalDate();
}

function snapshotDate(candidate?: string): string {
  return candidate && ISO_DATE_RE.test(candidate) ? candidate : todayLocalDate();
}

async function requireSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token || !(await validateSession(token))) {
    if (token) cookieStore.delete(SESSION_COOKIE);
    redirect("/login");
  }
  // Renewable on use (AC-2): validateSession extended the server-side
  // expiry; re-issue the cookie with a fresh 180-day Max-Age so the
  // browser does not drop it 180 days after login regardless of activity.
  // Cookies can only be set in Server Actions/Route Handlers, not Server
  // Components — app opens renew via /api/session/renew and every action.
  cookieStore.set(SESSION_COOKIE, token, sessionCookieOptions());
}

async function snapshotFor(
  localDate: string,
  deviceToday?: string,
): Promise<DashboardSnapshot> {
  return loadDashboardData({
    localDate,
    ...(deviceToday ? { deviceToday } : {}),
  });
}

export interface FavoritesAndRecents {
  pantryItems: PantryItem[];
  favoriteMeals: FavoriteMeal[];
  recentMeals: RecentMeal[];
}

export interface ConfirmedAiItem {
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  grams?: number | null;
  quantity?: number | null;
  unit?: string | null;
  assumptionNote?: string | null;
}

export async function getDay(localDate: string, deviceToday?: string): Promise<DayView> {
  await requireSession();
  // DayView includes the gamification summary computed from shared reads.
  const snapshot = await loadDashboardData({
    localDate,
    todayLocalDate: resolveDeviceToday(deviceToday),
  });
  return snapshot.day;
}

export async function addManualEntry(
  input: {
    localDate: string;
    name: string;
    kcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    grams: number | null;
    quantity: number | null;
    unit: string | null;
  },
  deviceToday?: string,
): Promise<DashboardMutationResult<{ entry: FoodEntry }>> {
  await requireSession();
  const entry = await createEntry(input);
  const snapshot = await snapshotFor(input.localDate, deviceToday);
  return { entry, ...snapshot };
}

// Multi-item submission: items saved together share a group (AC-17).
export async function addManualEntries(
  inputs: EntryInput[],
  deviceToday?: string,
): Promise<DashboardMutationResult<{ entries: FoodEntry[] }>> {
  await requireSession();
  const entries = await createEntriesSubmission(inputs);
  const snapshot = await snapshotFor(inputs[0]?.localDate ?? todayLocalDate(), deviceToday);
  return { entries, ...snapshot };
}

// The ONLY persisting path for AI estimates (AC-14): the /api/ai routes
// never save; Preview & Confirm calls this. Multi-item saves are grouped
// (AC-17) on the viewed/backdated date (AC-24) with assumption notes (AC-15).
export async function confirmAiEntries(
  localDate: string,
  items: ConfirmedAiItem[],
  deviceToday?: string,
): Promise<DashboardMutationResult<{ entries: FoodEntry[] }>> {
  await requireSession();
  const inputs: EntryInput[] = items.map((item) => ({
    localDate,
    name: item.name,
    kcal: Number(item.kcal),
    proteinG: Number(item.proteinG),
    carbsG: Number(item.carbsG),
    fatG: Number(item.fatG),
    grams: item.grams ?? null,
    quantity: item.quantity ?? null,
    unit: item.unit ?? null,
    groupId: null,
    assumptionNote: item.assumptionNote ?? null,
  }));
  const entries = await createEntriesSubmission(inputs);
  const snapshot = await snapshotFor(localDate, deviceToday);
  return { entries, ...snapshot };
}

// Confirming an AI correction updates the entry in place, preserving id,
// localDate, createdAt and groupId (AC-20).
export async function confirmEntryCorrection(
  entryId: string,
  patch: ConfirmedAiItem,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ entry: FoodEntry | null }>> {
  await requireSession();
  const existing = await getEntryById(entryId);
  if (!existing) {
    const snapshot = await snapshotFor(todayLocalDate(), deviceToday);
    return { entry: null, ...snapshot };
  }
  const clean: Partial<
    Pick<FoodEntry, "name" | "kcal" | "proteinG" | "carbsG" | "fatG" | "grams" | "quantity" | "unit" | "assumptionNote">
  > = {};
  if (patch.name !== undefined) clean.name = patch.name;
  if (patch.kcal !== undefined) clean.kcal = Number(patch.kcal);
  if (patch.proteinG !== undefined) clean.proteinG = Number(patch.proteinG);
  if (patch.carbsG !== undefined) clean.carbsG = Number(patch.carbsG);
  if (patch.fatG !== undefined) clean.fatG = Number(patch.fatG);
  if (patch.grams !== undefined) clean.grams = patch.grams ?? null;
  if (patch.quantity !== undefined) clean.quantity = patch.quantity ?? null;
  if (patch.unit !== undefined) clean.unit = patch.unit ?? null;
  if (patch.assumptionNote !== undefined) clean.assumptionNote = patch.assumptionNote ?? null;
  const entry = await updateEntry(entryId, clean);
  const snapshot = await snapshotFor(existing.localDate, deviceToday);
  return { entry, ...snapshot };
}

// Save a packaged product from a label photo or barcode scan into
// Favorites/Pantry (P3-T3, AC-22); session-guarded like every action.
export async function savePantryItemAction(
  input: PantryItemInput,
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ pantryItem: PantryItem }>> {
  await requireSession();
  const pantryItem = await savePantryItem(input);
  const snapshot = await snapshotFor(snapshotDate(localDate), deviceToday);
  return { pantryItem, ...snapshot };
}

// Non-secret AI provider/model switcher persistence (P2-T5, AC-5/AC-3).
export async function saveAiSettings(
  input: AiSettings,
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ settings: PublicSettings }>> {
  await requireSession();
  const primaryProvider =
    input.primaryProvider === "openrouter" || input.primaryProvider === "opencode_go"
      ? input.primaryProvider
      : null;
  await updateSettings({
    aiSettings: {
      primaryProvider,
      opencodeGoModel: typeof input.opencodeGoModel === "string" ? input.opencodeGoModel : "",
      openrouterModel: typeof input.openrouterModel === "string" ? input.openrouterModel : "",
    },
  });
  const snapshot = await snapshotFor(snapshotDate(localDate), deviceToday);
  return { settings: snapshot.day.settings, ...snapshot };
}

export async function editEntry(
  id: string,
  patch: {
    name: string;
    kcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    grams: number | null;
    quantity: number | null;
    unit: string | null;
  },
  deviceToday?: string,
): Promise<DashboardMutationResult<{ entry: FoodEntry | null }>> {
  await requireSession();
  const existing = await getEntryById(id);
  const entry = await updateEntry(id, patch);
  const snapshot = await snapshotFor(existing?.localDate ?? todayLocalDate(), deviceToday);
  return { entry, ...snapshot };
}

export async function scaleEntryByGrams(
  id: string,
  grams: number,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ entry: FoodEntry | null }>> {
  await requireSession();
  const found = await getEntryById(id);
  if (!found) {
    const snapshot = await snapshotFor(todayLocalDate(), deviceToday);
    return { entry: null, ...snapshot };
  }
  const scaled = scaleByGrams(found, grams);
  const entry = await updateEntry(id, {
    kcal: scaled.kcal,
    proteinG: scaled.proteinG,
    carbsG: scaled.carbsG,
    fatG: scaled.fatG,
    grams: scaled.grams ?? null,
  });
  const snapshot = await snapshotFor(found.localDate, deviceToday);
  return { entry, ...snapshot };
}

export async function scaleEntryByMultiplier(
  id: string,
  multiplier: number,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ entry: FoodEntry | null }>> {
  await requireSession();
  const found = await getEntryById(id);
  if (!found) {
    const snapshot = await snapshotFor(todayLocalDate(), deviceToday);
    return { entry: null, ...snapshot };
  }
  const scaled = scaleByQuantity(found, multiplier);
  const entry = await updateEntry(id, {
    kcal: scaled.kcal,
    proteinG: scaled.proteinG,
    carbsG: scaled.carbsG,
    fatG: scaled.fatG,
    quantity: scaled.quantity ?? null,
  });
  const snapshot = await snapshotFor(found.localDate, deviceToday);
  return { entry, ...snapshot };
}

export async function deleteEntry(
  id: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ deleted: boolean }>> {
  await requireSession();
  const existing = await getEntryById(id);
  const deleted = await softDeleteEntry(id);
  const snapshot = await snapshotFor(existing?.localDate ?? todayLocalDate(), deviceToday);
  return { deleted, ...snapshot };
}

export async function undoDeleteEntry(
  id: string,
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ restored: boolean }>> {
  await requireSession();
  const restored = await restoreEntry(id);
  const snapshot = await snapshotFor(snapshotDate(localDate), deviceToday);
  return { restored, ...snapshot };
}

export async function saveFoodDefaults(
  input: {
    meatVegDefault: "raw" | "cooked";
    riceDefault: "cooked" | "raw";
    extraRules: string;
  },
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ settings: PublicSettings }>> {
  await requireSession();
  await updateSettings({ foodDefaults: input });
  const snapshot = await snapshotFor(snapshotDate(localDate), deviceToday);
  return { settings: snapshot.day.settings, ...snapshot };
}

export async function saveTheme(
  theme: "system" | "light" | "dark",
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ settings: PublicSettings }>> {
  await requireSession();
  await updateSettings({ theme });
  const snapshot = await snapshotFor(snapshotDate(localDate), deviceToday);
  return { settings: snapshot.day.settings, ...snapshot };
}

export async function applyGoal(
  localDate: string,
  goal: { kcal: number; proteinG: number; carbsG: number; fatG: number; kind: "limit" | "surplus" },
  meta?: { profile: TdeeProfile; selection: GoalSelection },
  deviceToday?: string,
): Promise<DashboardMutationResult<{ settings: PublicSettings }>> {
  await requireSession();
  await setGoalForDate(localDate, goal);
  await updateSettings({
    manualGoal: null,
    ...(meta ? { tdeeProfile: meta.profile, tdeeGoalSelection: meta.selection } : {}),
  });
  const snapshot = await snapshotFor(localDate, deviceToday);
  return { settings: snapshot.day.settings, ...snapshot };
}

export async function overrideGoal(
  input: { kcal: number; proteinG: number; carbsG: number; fatG: number },
  localDate: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ settings: PublicSettings }>> {
  await requireSession();
  // Written as the viewed date's snapshot so the override takes effect
  // for that day at any time, even if a goal snapshot already exists (AC-30).
  await applyManualOverride(localDate, input);
  const snapshot = await snapshotFor(localDate, deviceToday);
  return { settings: snapshot.day.settings, ...snapshot };
}

// ---------------------------------------------------------------------------
// Phase 4: Favorites/Pantry/Recent one-tap re-log, Trends/Weight, and
// opt-in auto TDEE recalculation (P4-T2/P4-T3, AC-2/AC-11/AC-17/AC-19/
// AC-22/AC-23/AC-24/AC-25/AC-26/AC-30).

function favoriteItemFromEntry(entry: FoodEntry) {
  return {
    name: entry.name,
    kcal: entry.kcal,
    proteinG: entry.proteinG,
    carbsG: entry.carbsG,
    fatG: entry.fatG,
    grams: entry.grams,
    quantity: entry.quantity,
    unit: entry.unit,
    assumptionNote: entry.assumptionNote,
  };
}

export async function getFavoritesAndRecents(): Promise<FavoritesAndRecents> {
  await requireSession();
  return {
    pantryItems: await listPantryItems(),
    favoriteMeals: await listFavoriteMeals(),
    recentMeals: deriveRecentMeals(await listRecentEntries()),
  };
}

export async function saveEntryToFavorites(
  entryId: string,
  name?: string,
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ favorite: FavoriteMeal }>> {
  await requireSession();
  const entry = await getEntryById(entryId);
  if (!entry) throw new Error("Entry not found.");
  const favorite = await saveFavoriteMeal({
    name: name?.trim() || entry.name,
    items: [favoriteItemFromEntry(entry)],
  });
  const date =
    localDate && ISO_DATE_RE.test(localDate) ? localDate : entry.localDate;
  const snapshot = await snapshotFor(date, deviceToday);
  return { favorite, ...snapshot };
}

export async function saveGroupToFavorites(
  groupId: string,
  name?: string,
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ favorite: FavoriteMeal }>> {
  await requireSession();
  const entries = (await listAllEntries()).filter((e) => e.groupId === groupId);
  if (entries.length === 0) throw new Error("Grouped meal not found.");
  const favorite = await saveFavoriteMeal({
    name: name?.trim() || entries.map((e) => e.name).join(" + "),
    items: entries.map(favoriteItemFromEntry),
  });
  const date =
    localDate && ISO_DATE_RE.test(localDate) ? localDate : entries[0].localDate;
  const snapshot = await snapshotFor(date, deviceToday);
  return { favorite, ...snapshot };
}

export async function saveFavoriteMealAction(
  input: FavoriteMealInput,
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ favorite: FavoriteMeal }>> {
  await requireSession();
  const favorite = await saveFavoriteMeal(input);
  const snapshot = await snapshotFor(snapshotDate(localDate), deviceToday);
  return { favorite, ...snapshot };
}

export async function deleteFavoriteMealAction(
  id: string,
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ removed: boolean }>> {
  await requireSession();
  const removed = await deleteFavoriteMeal(id);
  const snapshot = await snapshotFor(snapshotDate(localDate), deviceToday);
  return { removed, ...snapshot };
}

export async function deletePantryItemAction(
  id: string,
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ removed: boolean }>> {
  await requireSession();
  const removed = await deletePantryItem(id);
  const snapshot = await snapshotFor(snapshotDate(localDate), deviceToday);
  return { removed, ...snapshot };
}

export async function relogPantryItem(
  pantryId: string,
  localDate: string,
  opts: { grams?: number } = {},
  deviceToday?: string,
): Promise<DashboardMutationResult<{ entries: FoodEntry[] }>> {
  await requireSession();
  const item = (await listPantryItems()).find((p) => p.id === pantryId);
  if (!item) throw new Error("Pantry item not found.");
  const entries = await createEntriesSubmission(buildRelogEntriesFromPantry(item, localDate, opts));
  const snapshot = await snapshotFor(localDate, deviceToday);
  return { entries, ...snapshot };
}

export async function relogFavoriteMeal(
  favoriteId: string,
  localDate: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ entries: FoodEntry[] }>> {
  await requireSession();
  const favorite = (await listFavoriteMeals()).find((f) => f.id === favoriteId);
  if (!favorite) throw new Error("Favorite meal not found.");
  const entries = await createEntriesSubmission(buildRelogEntriesFromFavorite(favorite, localDate));
  const snapshot = await snapshotFor(localDate, deviceToday);
  return { entries, ...snapshot };
}

export async function relogRecentMeal(
  recent: RecentMeal | string,
  localDate: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ entries: FoodEntry[] }>> {
  await requireSession();
  const resolved =
    typeof recent === "string"
      ? deriveRecentMeals(await listRecentEntries()).find((r) => r.key === recent)
      : recent;
  if (!resolved) throw new Error("Recent meal not found.");
  const entries = await createEntriesSubmission(buildRelogEntriesFromRecent(resolved, localDate));
  const snapshot = await snapshotFor(localDate, deviceToday);
  return { entries, ...snapshot };
}

export async function getTrendsView(anchorDate: string): Promise<TrendsData> {
  await requireSession();
  return loadTrendsData({ localDate: anchorDate });
}

export async function logWeightCheckIn(input: {
  localDate: string;
  weightKg: number;
  note?: string | null;
  todayLocalDate?: string;
  snapshotDate?: string;
}): Promise<DashboardMutationResult<{ record: WeightCheckIn }>> {
  await requireSession();
  const record = await saveWeightCheckIn({
    localDate: input.localDate,
    weightKg: input.weightKg,
    note: input.note,
  });
  const settings = await getSettings();
  const checkIns = await listWeightCheckIns();
  const effectiveToday = resolveDeviceToday(input.todayLocalDate);
  // Ignore future-dated check-ins (e.g. another timezone) when deciding whether
  // this weigh-in is the latest one that should recalculate today's goal.
  const eligible = checkIns.filter((c) => c.localDate <= effectiveToday);
  const latest = eligible[eligible.length - 1];
  let recalculatedToday = false;
  if (
    settings.autoRecalcTdee &&
    settings.tdeeProfile &&
    settings.tdeeGoalSelection &&
    latest &&
    latest.localDate === record.localDate
  ) {
    const recalculated = recalculateTdeeForWeight(
      settings.tdeeProfile,
      settings.tdeeGoalSelection,
      record.weightKg,
    );
    await setGoalForDate(effectiveToday, recalculated);
    await updateSettings({
      manualGoal: null,
      tdeeProfile: { ...settings.tdeeProfile, weightKg: record.weightKg },
    });
    recalculatedToday = true;
  }
  const localDate =
    input.snapshotDate && ISO_DATE_RE.test(input.snapshotDate)
      ? input.snapshotDate
      : recalculatedToday
        ? effectiveToday
        : record.localDate;
  const snapshot = await snapshotFor(localDate, effectiveToday);
  return { record, ...snapshot };
}

export async function deleteWeightCheckInAction(
  id: string,
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ removed: boolean }>> {
  await requireSession();
  let targetDate = localDate && ISO_DATE_RE.test(localDate) ? localDate : null;
  if (!targetDate) {
    const checkIns = await listWeightCheckIns();
    targetDate = checkIns.find((checkIn) => checkIn.id === id)?.localDate ?? null;
  }
  const removed = await deleteWeightCheckIn(id);
  const snapshot = await snapshotFor(targetDate ?? todayLocalDate(), deviceToday);
  return { removed, ...snapshot };
}

export async function saveAutoRecalcTdee(
  enabled: boolean,
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ settings: PublicSettings }>> {
  await requireSession();
  await updateSettings({ autoRecalcTdee: enabled === true });
  const snapshot = await snapshotFor(snapshotDate(localDate), deviceToday);
  return { settings: snapshot.day.settings, ...snapshot };
}

// ---------------------------------------------------------------------------
// Phase 11: daily gym cardio actions (P11-T3, P11-AC-3). Each action is
// session-guarded, recomputes kcal server-side in the store, persists, and
// returns the refreshed day+trends snapshot; food/targets/settings/TDEE/
// gamification are never mutated.

export async function logCardioSession(
  input: CardioSessionInput,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ session: CardioSession }>> {
  await requireSession();
  const session = await createCardioSession(input);
  const snapshot = await snapshotFor(session.localDate, deviceToday);
  return { session, ...snapshot };
}

export async function editCardioSession(
  id: string,
  input: CardioSessionInput,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ session: CardioSession | null }>> {
  await requireSession();
  const session = await updateCardioSession(id, input);
  const date =
    session?.localDate ??
    (input && typeof input.localDate === "string" && ISO_DATE_RE.test(input.localDate)
      ? input.localDate
      : todayLocalDate());
  const snapshot = await snapshotFor(date, deviceToday);
  return { session, ...snapshot };
}

export async function deleteCardioSessionAction(
  id: string,
  localDate?: string,
  deviceToday?: string,
): Promise<DashboardMutationResult<{ removed: boolean }>> {
  await requireSession();
  const removed = await deleteCardioSession(id);
  const snapshot = await snapshotFor(snapshotDate(localDate), deviceToday);
  return { removed, ...snapshot };
}

export async function changePasscode(current: string, next: string): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!(await checkPasscode(current))) return { ok: false, error: "Current passcode is wrong." };
  if (next.length < 6) return { ok: false, error: "New passcode must be at least 6 characters." };
  await updateSettings({ passcodeHash: hashPasscode(next) });
  await revokeAllSessions();
  (await cookies()).delete(SESSION_COOKIE);
  return { ok: true };
}

export async function logout(): Promise<void> {
  const cookieStore = await cookies();
  await revokeSession(cookieStore.get(SESSION_COOKIE)?.value);
  cookieStore.delete(SESSION_COOKIE);
  redirect("/login");
}
