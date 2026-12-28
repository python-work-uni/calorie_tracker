// One-tap metric CSV and versioned JSON export builders (P4-T5,
// AC-3/AC-23/AC-27). Pure functions; relative .ts imports only.

import type {
  AppSettings,
  CardioSession,
  FavoriteMeal,
  FoodEntry,
  PantryItem,
  WeightCheckIn,
} from "./store.ts";
import type { TargetSnapshot } from "./dates.ts";

function chronological(entries: FoodEntry[]): FoodEntry[] {
  return entries
    .filter((e) => !e.deletedAt)
    .sort(
      (a, b) =>
        a.localDate.localeCompare(b.localDate) ||
        a.createdAt.localeCompare(b.createdAt),
    );
}

export interface JsonExportInput {
  entries: FoodEntry[];
  snapshots: TargetSnapshot[];
  pantryItems: PantryItem[];
  favoriteMeals: FavoriteMeal[];
  weightCheckIns: WeightCheckIn[];
  settings: Partial<AppSettings> & Record<string, unknown>;
  cardioSessions?: CardioSession[];
  exportedAt?: string;
}

function sanitizeSettings(settings: JsonExportInput["settings"]) {
  return {
    foodDefaults: settings.foodDefaults ?? null,
    aiSettings: settings.aiSettings
      ? {
          primaryProvider: settings.aiSettings.primaryProvider ?? null,
          opencodeGoModel: settings.aiSettings.opencodeGoModel ?? "",
          openrouterModel: settings.aiSettings.openrouterModel ?? "",
        }
      : null,
    theme: settings.theme ?? "system",
    goal: settings.goal ?? null,
    manualGoal: settings.manualGoal ?? null,
    tdeeProfile: settings.tdeeProfile ?? null,
    tdeeGoalSelection: settings.tdeeGoalSelection ?? null,
    autoRecalcTdee: settings.autoRecalcTdee === true,
  };
}

function cardioChronological(sessions: CardioSession[]): CardioSession[] {
  return [...sessions].sort(
    (a, b) =>
      a.localDate.localeCompare(b.localDate) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
}

export function buildJsonExport(input: JsonExportInput) {
  return {
    schemaVersion: 1,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    units: { energy: "kcal", macros: "g", bodyWeight: "kg", height: "cm" },
    entries: chronological(input.entries ?? []),
    targetSnapshots: input.snapshots ?? [],
    pantryItems: input.pantryItems ?? [],
    favoriteMeals: input.favoriteMeals ?? [],
    weightCheckIns: input.weightCheckIns ?? [],
    cardioSessions: cardioChronological(input.cardioSessions ?? []),
    settings: sanitizeSettings(input.settings ?? {}),
  };
}

const CSV_COLUMNS = [
  "local_date",
  "created_at",
  "group_id",
  "name",
  "kcal",
  "protein_g",
  "carbs_g",
  "fat_g",
  "grams",
  "quantity",
  "unit",
  "assumption_note",
] as const;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const CSV_CARDIO_COLUMNS = [
  "record_type",
  "machine",
  "duration_min",
  "age_years",
  "weight_kg",
  "resistance_level",
  "cadence_rpm",
  "incline_deg",
  "speed_kmh",
  "distance_km",
] as const;

export function buildCsvExport(
  entries: FoodEntry[],
  cardioSessions: CardioSession[] = [],
): string {
  const foodEntries = chronological(entries);
  if (!cardioSessions || cardioSessions.length === 0) {
    const rows = foodEntries.map((entry) =>
      [
        entry.localDate,
        entry.createdAt,
        entry.groupId,
        entry.name,
        entry.kcal,
        entry.proteinG,
        entry.carbsG,
        entry.fatG,
        entry.grams,
        entry.quantity,
        entry.unit,
        entry.assumptionNote,
      ]
        .map(csvCell)
        .join(","),
    );
    return [CSV_COLUMNS.join(","), ...rows].join("\n") + "\n";
  }

  const header = [...CSV_COLUMNS, ...CSV_CARDIO_COLUMNS];
  type CombinedRow = {
    localDate: string;
    createdAt: string;
    cells: unknown[];
  };
  const combined: CombinedRow[] = [];
  for (const entry of foodEntries) {
    combined.push({
      localDate: entry.localDate,
      createdAt: entry.createdAt,
      cells: [
        entry.localDate,
        entry.createdAt,
        entry.groupId,
        entry.name,
        entry.kcal,
        entry.proteinG,
        entry.carbsG,
        entry.fatG,
        entry.grams,
        entry.quantity,
        entry.unit,
        entry.assumptionNote,
        "food",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ],
    });
  }
  for (const session of cardioSessions) {
    combined.push({
      localDate: session.localDate,
      createdAt: session.createdAt,
      cells: [
        session.localDate,
        session.createdAt,
        "",
        session.machine === "bike" ? "Cardio: Technogym bike" : "Cardio: treadmill",
        session.kcal,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "cardio",
        session.machine,
        session.durationMin,
        session.ageYears,
        session.weightKg,
        session.resistanceLevel,
        session.cadenceRpm,
        session.inclineDeg,
        session.speedKmh,
        session.distanceKm,
      ],
    });
  }
  combined.sort(
    (a, b) =>
      a.localDate.localeCompare(b.localDate) ||
      a.createdAt.localeCompare(b.createdAt),
  );
  const rows = combined.map((row) => row.cells.map(csvCell).join(","));
  return [header.join(","), ...rows].join("\n") + "\n";
}
