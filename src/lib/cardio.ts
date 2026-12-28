// Daily gym cardio calorie engine (Phase 11, P11-T1 / P11-AC-1).
//
// Pure module: no I/O, no React. Standard gross equations:
// - Treadmill: ACSM walking equation using tan(incline degrees) as grade and
//   an optional distance-derived average speed.
// - Technogym bike: MET by resistance level (1-25) with an optional clamped
//   cadence factor.
// Age is captured, validated and stored per session but intentionally does
// not enter either standard gross equation.

export type CardioMachine = "bike" | "treadmill";

export interface CardioInput {
  machine: CardioMachine;
  durationMin: number;
  ageYears: number;
  weightKg: number;
  resistanceLevel?: number | null;
  cadenceRpm?: number | null;
  inclineDeg?: number | null;
  speedKmh?: number | null;
  distanceKm?: number | null;
}

export interface CardioSessionInput extends CardioInput {
  localDate: string;
}

export interface CardioSession {
  id: string;
  localDate: string;
  createdAt: string;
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
}

export interface CardioPresetProfile {
  ageYears?: unknown;
  weightKg?: unknown;
}

export interface CardioPresets {
  ageYears: number;
  weightKg: number;
}

export const DEFAULT_CARDIO_AGE_YEARS = 22;
export const DEFAULT_CARDIO_WEIGHT_KG = 85;

function requirePositiveNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${field} must be a finite positive number.`);
  }
  return value;
}

function requireFiniteNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${field} must be a finite number.`);
  }
  return value;
}

function requirePositiveOptional(value: unknown, field: string): number | null {
  if (value === null || value === undefined) return null;
  return requirePositiveNumber(value, field);
}

export function calculateCardioKcal(input: CardioInput): number {
  if (!input || typeof input !== "object") {
    throw new Error("Cardio input must be an object.");
  }
  const machine = (input as { machine?: unknown }).machine;
  if (machine !== "bike" && machine !== "treadmill") {
    throw new Error('machine must be "bike" or "treadmill".');
  }

  const durationMin = requirePositiveNumber(input.durationMin, "durationMin");
  const ageYears = requirePositiveNumber(input.ageYears, "ageYears");
  const weightKg = requirePositiveNumber(input.weightKg, "weightKg");
  // Age is validated above but intentionally not used in the standard gross
  // equations below (no invented age factor).
  void ageYears;

  let kcal: number;
  if (machine === "treadmill") {
    const inclineDeg = requireFiniteNumber(input.inclineDeg, "inclineDeg");
    if (inclineDeg < 0 || inclineDeg > 15) {
      throw new Error("inclineDeg must be between 0 and 15 degrees.");
    }
    const speedKmh = requirePositiveNumber(input.speedKmh, "speedKmh");
    const distanceKm = requirePositiveOptional(input.distanceKm, "distanceKm");

    const grade = Math.tan((inclineDeg * Math.PI) / 180);
    const v =
      distanceKm !== null
        ? (distanceKm * 1000) / durationMin
        : (speedKmh * 1000) / 60;
    const vo2 = 3.5 + 0.1 * v + 1.8 * v * grade;
    kcal = Math.round(((vo2 * weightKg) / 1000) * 5.0 * durationMin);
  } else {
    const level = requireFiniteNumber(input.resistanceLevel, "resistanceLevel");
    if (!Number.isInteger(level) || level < 1 || level > 25) {
      throw new Error("resistanceLevel must be an integer between 1 and 25.");
    }
    const cadenceRpm = requirePositiveOptional(input.cadenceRpm, "cadenceRpm");

    const levelMet = 3.0 + 0.375 * (level - 1);
    const cadenceFactor =
      cadenceRpm === null ? 1 : Math.min(1.3, Math.max(0.7, cadenceRpm / 70));
    const met = levelMet * cadenceFactor;
    kcal = Math.round((met * 3.5 * weightKg) / 200 * durationMin);
  }

  if (!Number.isFinite(kcal)) {
    throw new Error("Cardio kcal calculation produced a non-finite value.");
  }
  return kcal;
}

export function resolveCardioPresets(
  profile: CardioPresetProfile | null | undefined,
): CardioPresets {
  const age = profile?.ageYears;
  const weight = profile?.weightKg;
  const ageYears =
    typeof age === "number" && Number.isFinite(age) && age > 0
      ? age
      : DEFAULT_CARDIO_AGE_YEARS;
  const weightKg =
    typeof weight === "number" && Number.isFinite(weight) && weight > 0
      ? weight
      : DEFAULT_CARDIO_WEIGHT_KG;
  return { ageYears, weightKg };
}
