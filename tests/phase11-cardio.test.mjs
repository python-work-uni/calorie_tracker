import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers.mjs";

// Phase 11 / P11-T1 (P11-AC-1).
// Covers the pure cardio calorie engine and preset resolution:
// - exact ACSM gross walking treadmill formula (degrees -> tan grade, optional
//   distance-derived average speed) and fixed reference vectors;
// - exact MET/level Technogym bike formula with clamped cadence factor and
//   fixed reference vectors;
// - input validation rejects missing/invalid/out-of-range inputs with Error;
// - age is validated but does not enter either standard gross equation;
// - resolveCardioPresets falls back independently to 22 years / 85 kg.
// Contracts: TASKS.md "Phase 11 acceptance contract (2026-12-28)".

async function loadCardio() {
  const mod = await loadModule("../src/lib/cardio.ts", [
    "calculateCardioKcal",
    "resolveCardioPresets",
  ]);
  assert.equal(
    mod.DEFAULT_CARDIO_AGE_YEARS,
    22,
    "src/lib/cardio.ts must export DEFAULT_CARDIO_AGE_YEARS = 22 (P11-AC-1)",
  );
  assert.equal(
    mod.DEFAULT_CARDIO_WEIGHT_KG,
    85,
    "src/lib/cardio.ts must export DEFAULT_CARDIO_WEIGHT_KG = 85 (P11-AC-1)",
  );
  return mod;
}

function bike(overrides = {}) {
  return {
    machine: "bike",
    durationMin: 30,
    ageYears: 22,
    weightKg: 85,
    resistanceLevel: 12,
    cadenceRpm: null,
    ...overrides,
  };
}

function treadmill(overrides = {}) {
  return {
    machine: "treadmill",
    durationMin: 30,
    ageYears: 22,
    weightKg: 85,
    inclineDeg: 5,
    speedKmh: 4.8,
    distanceKm: null,
    ...overrides,
  };
}

test("P11-AC-1/P11-T1: module exports calculateCardioKcal, resolveCardioPresets and preset default constants", async () => {
  const mod = await loadCardio();
  assert.equal(typeof mod.calculateCardioKcal, "function", "calculateCardioKcal must be a function");
  assert.equal(typeof mod.resolveCardioPresets, "function", "resolveCardioPresets must be a function");
  assert.equal(mod.DEFAULT_CARDIO_AGE_YEARS, 22);
  assert.equal(mod.DEFAULT_CARDIO_WEIGHT_KG, 85);
});

test("P11-AC-1/P11-T1: treadmill ACSM walking formula matches all fixed reference vectors and distance override", async () => {
  const { calculateCardioKcal } = await loadCardio();

  // Fixed P11-AC-1 reference vectors at 85 kg, 30 min.
  assert.equal(
    calculateCardioKcal(treadmill({ inclineDeg: 5, speedKmh: 4.8, distanceKm: null })),
    307,
    "treadmill 85 kg / 30 min / 5 deg / 4.8 km/h must be 307 kcal (P11-AC-1)",
  );
  assert.equal(
    calculateCardioKcal(treadmill({ inclineDeg: 0, speedKmh: 4.8, distanceKm: null })),
    147,
    "treadmill 85 kg / 30 min / 0 deg / 4.8 km/h must be 147 kcal (P11-AC-1)",
  );
  assert.equal(
    calculateCardioKcal(treadmill({ inclineDeg: 5, speedKmh: 4.8, distanceKm: 2.2 })),
    285,
    "treadmill with distanceKm=2.2 must derive average speed and return 285 kcal (P11-AC-1)",
  );

  // Distance override wins over speedKmh (speed value is ignored when distance is supplied).
  assert.equal(
    calculateCardioKcal(treadmill({ inclineDeg: 5, speedKmh: 9.9, distanceKm: 2.2 })),
    285,
    "distanceKm must override speedKmh for the average-speed calculation (P11-AC-1)",
  );

  // Boundary inputs produce finite whole integers matching the fixed formula.
  const top = calculateCardioKcal(treadmill({ inclineDeg: 15, speedKmh: 6 }));
  assert.equal(Number.isInteger(top), true, "treadmill kcal must be rounded to an integer (P11-AC-1)");
  assert.equal(top, 787, "treadmill 85 kg / 30 min / 15 deg / 6 km/h must be 787 kcal (P11-AC-1)");
  const flat = calculateCardioKcal(treadmill({ inclineDeg: 0, speedKmh: 6 }));
  assert.equal(flat, 172, "treadmill 85 kg / 30 min / 0 deg / 6 km/h must be 172 kcal (P11-AC-1)");
});

test("P11-AC-1/P11-T1: Technogym bike MET/level formula matches all fixed reference vectors and cadence clamp", async () => {
  const { calculateCardioKcal } = await loadCardio();

  // Fixed P11-AC-1 reference vectors at 85 kg, 30 min.
  assert.equal(
    calculateCardioKcal(bike({ resistanceLevel: 12, cadenceRpm: null })),
    318,
    "bike level 12, no cadence, 85 kg / 30 min must be 318 kcal (P11-AC-1)",
  );
  assert.equal(
    calculateCardioKcal(bike({ resistanceLevel: 12, cadenceRpm: 80 })),
    363,
    "bike level 12, cadence 80 RPM, 85 kg / 30 min must be 363 kcal (P11-AC-1)",
  );
  assert.equal(
    calculateCardioKcal(bike({ resistanceLevel: 1, cadenceRpm: null })),
    134,
    "bike level 1, no cadence, 85 kg / 30 min must be 134 kcal (P11-AC-1)",
  );
  assert.equal(
    calculateCardioKcal(bike({ resistanceLevel: 25, cadenceRpm: null })),
    536,
    "bike level 25, no cadence, 85 kg / 30 min must be 536 kcal (P11-AC-1)",
  );

  // Cadence factor clamps to [0.7, 1.3]: 49 RPM = 0.7, 91 RPM = 1.3.
  assert.equal(
    calculateCardioKcal(bike({ resistanceLevel: 12, cadenceRpm: 49 })),
    223,
    "bike level 12, cadence 49 RPM (0.7 factor) must be 223 kcal (P11-AC-1)",
  );
  assert.equal(
    calculateCardioKcal(bike({ resistanceLevel: 12, cadenceRpm: 10 })),
    223,
    "bike cadence below 49 RPM must clamp to the 0.7 lower bound (P11-AC-1)",
  );
  assert.equal(
    calculateCardioKcal(bike({ resistanceLevel: 12, cadenceRpm: 91 })),
    413,
    "bike level 12, cadence 91 RPM (1.3 factor) must be 413 kcal (P11-AC-1)",
  );
  assert.equal(
    calculateCardioKcal(bike({ resistanceLevel: 12, cadenceRpm: 200 })),
    413,
    "bike cadence above 91 RPM must clamp to the 1.3 upper bound (P11-AC-1)",
  );
  assert.equal(
    calculateCardioKcal(bike({ resistanceLevel: 12, cadenceRpm: 80 })),
    363,
    "bike with cadence 80 RPM must use the unclamped 80/70 factor and return 363 kcal (P11-AC-1)",
  );
  const result = calculateCardioKcal(bike({ resistanceLevel: 12, cadenceRpm: 80 }));
  assert.equal(Number.isInteger(result), true, "bike kcal must be rounded to an integer (P11-AC-1)");
});

test("P11-AC-1/P11-T1: age is required/validated but changing age alone never changes kcal for either machine", async () => {
  const { calculateCardioKcal } = await loadCardio();

  for (const age of [18, 22, 45, 70, 95.5]) {
    assert.equal(
      calculateCardioKcal(treadmill({ ageYears: age })),
      307,
      `treadmill kcal must not depend on ageYears (age=${age}) (P11-AC-1)`,
    );
    assert.equal(
      calculateCardioKcal(bike({ ageYears: age })),
      318,
      `bike kcal must not depend on ageYears (age=${age}) (P11-AC-1)`,
    );
  }

  // Invalid age still rejects like any other required numeric input.
  for (const badAge of [0, -1, NaN, Infinity, -Infinity, undefined, null, "30"]) {
    assert.throws(
      () => calculateCardioKcal(treadmill({ ageYears: badAge })),
      Error,
      `ageYears=${String(badAge)} must be rejected for treadmill (P11-AC-1)`,
    );
    assert.throws(
      () => calculateCardioKcal(bike({ ageYears: badAge })),
      Error,
      `ageYears=${String(badAge)} must be rejected for bike (P11-AC-1)`,
    );
  }
});

test("P11-AC-1/P11-T1: calculateCardioKcal rejects invalid, missing and out-of-range inputs instead of returning NaN/negative/Infinity", async () => {
  const { calculateCardioKcal } = await loadCardio();

  const sharedCases = [
    ["missing machine", { ...bike(), machine: undefined }],
    ["unknown machine", { ...bike(), machine: "rower" }],
    ["empty machine", { ...bike(), machine: "" }],
    ["zero duration", { ...bike(), durationMin: 0 }],
    ["negative duration", { ...bike(), durationMin: -5 }],
    ["NaN duration", { ...bike(), durationMin: NaN }],
    ["Infinity duration", { ...bike(), durationMin: Infinity }],
    ["missing duration", { ...bike(), durationMin: undefined }],
    ["string duration", { ...bike(), durationMin: "30" }],
    ["zero weight", { ...bike(), weightKg: 0 }],
    ["negative weight", { ...bike(), weightKg: -85 }],
    ["NaN weight", { ...bike(), weightKg: NaN }],
    ["Infinity weight", { ...bike(), weightKg: Infinity }],
    ["missing weight", { ...bike(), weightKg: undefined }],
    ["string weight", { ...bike(), weightKg: "85" }],
  ];
  for (const [label, input] of sharedCases) {
    assert.throws(
      () => calculateCardioKcal(input),
      Error,
      `${label} must throw an Error (P11-AC-1)`,
    );
  }

  const treadmillCases = [
    ["missing incline", { ...treadmill(), inclineDeg: undefined }],
    ["negative incline", { ...treadmill(), inclineDeg: -0.1 }],
    ["incline above 15", { ...treadmill(), inclineDeg: 15.1 }],
    ["NaN incline", { ...treadmill(), inclineDeg: NaN }],
    ["Infinity incline", { ...treadmill(), inclineDeg: Infinity }],
    ["string incline", { ...treadmill(), inclineDeg: "5" }],
    ["missing speed", { ...treadmill(), speedKmh: undefined }],
    ["zero speed", { ...treadmill(), speedKmh: 0 }],
    ["negative speed", { ...treadmill(), speedKmh: -4.8 }],
    ["NaN speed", { ...treadmill(), speedKmh: NaN }],
    ["Infinity speed", { ...treadmill(), speedKmh: Infinity }],
    ["zero distance", { ...treadmill(), distanceKm: 0 }],
    ["negative distance", { ...treadmill(), distanceKm: -1 }],
    ["NaN distance", { ...treadmill(), distanceKm: NaN }],
    ["Infinity distance", { ...treadmill(), distanceKm: Infinity }],
    ["string distance", { ...treadmill(), distanceKm: "2.2" }],
  ];
  for (const [label, input] of treadmillCases) {
    assert.throws(
      () => calculateCardioKcal(input),
      Error,
      `treadmill ${label} must throw an Error (P11-AC-1)`,
    );
  }

  const bikeCases = [
    ["missing resistance level", { ...bike(), resistanceLevel: undefined }],
    ["null resistance level", { ...bike(), resistanceLevel: null }],
    ["level below 1", { ...bike(), resistanceLevel: 0 }],
    ["level above 25", { ...bike(), resistanceLevel: 26 }],
    ["fractional level", { ...bike(), resistanceLevel: 12.5 }],
    ["NaN level", { ...bike(), resistanceLevel: NaN }],
    ["Infinity level", { ...bike(), resistanceLevel: Infinity }],
    ["string level", { ...bike(), resistanceLevel: "12" }],
    ["zero cadence", { ...bike(), cadenceRpm: 0 }],
    ["negative cadence", { ...bike(), cadenceRpm: -10 }],
    ["NaN cadence", { ...bike(), cadenceRpm: NaN }],
    ["Infinity cadence", { ...bike(), cadenceRpm: Infinity }],
    ["string cadence", { ...bike(), cadenceRpm: "80" }],
  ];
  for (const [label, input] of bikeCases) {
    assert.throws(
      () => calculateCardioKcal(input),
      Error,
      `bike ${label} must throw an Error (P11-AC-1)`,
    );
  }

  // Valid boundary inputs never return NaN, negative or Infinity.
  for (const input of [
    treadmill({ inclineDeg: 0, speedKmh: 0.1 }),
    treadmill({ inclineDeg: 15, speedKmh: 20 }),
    bike({ resistanceLevel: 1 }),
    bike({ resistanceLevel: 25, cadenceRpm: 1 }),
  ]) {
    const kcal = calculateCardioKcal(input);
    assert.equal(Number.isFinite(kcal), true, `kcal must be finite for valid boundary input (P11-AC-1)`);
    assert.equal(kcal >= 0, true, `kcal must be non-negative (P11-AC-1)`);
    assert.equal(Number.isInteger(kcal), true, `kcal must be an integer (P11-AC-1)`);
  }
});

test("P11-AC-1/P11-T1: resolveCardioPresets uses each valid profile value independently and falls back to 22 years / 85 kg", async () => {
  const { resolveCardioPresets } = await loadCardio();

  assert.deepEqual(
    resolveCardioPresets(null),
    { ageYears: 22, weightKg: 85 },
    "null profile must use default presets 22 years / 85 kg (P11-AC-1)",
  );
  assert.deepEqual(
    resolveCardioPresets(undefined),
    { ageYears: 22, weightKg: 85 },
    "undefined profile must use default presets 22 years / 85 kg (P11-AC-1)",
  );
  assert.deepEqual(
    resolveCardioPresets({}),
    { ageYears: 22, weightKg: 85 },
    "empty profile must use default presets 22 years / 85 kg (P11-AC-1)",
  );

  assert.deepEqual(
    resolveCardioPresets({ ageYears: 41, weightKg: 73.5 }),
    { ageYears: 41, weightKg: 73.5 },
    "finite positive profile age/weight must seed presets (P11-AC-1)",
  );
  assert.deepEqual(
    resolveCardioPresets({ ageYears: 37, weightKg: 0 }),
    { ageYears: 37, weightKg: 85 },
    "invalid weight falls back to 85 kg independently of valid age (P11-AC-1)",
  );
  assert.deepEqual(
    resolveCardioPresets({ ageYears: -4, weightKg: 70 }),
    { ageYears: 22, weightKg: 70 },
    "invalid age falls back to 22 years independently of valid weight (P11-AC-1)",
  );
  assert.deepEqual(
    resolveCardioPresets({ ageYears: NaN, weightKg: Infinity }),
    { ageYears: 22, weightKg: 85 },
    "non-finite profile values fall back to defaults (P11-AC-1)",
  );
  assert.deepEqual(
    resolveCardioPresets({ ageYears: 0, weightKg: -1 }),
    { ageYears: 22, weightKg: 85 },
    "zero/negative profile values fall back to defaults (P11-AC-1)",
  );
  assert.deepEqual(
    resolveCardioPresets({ ageYears: "35", weightKg: "80" }),
    { ageYears: 22, weightKg: 85 },
    "non-numeric profile values fall back to defaults (P11-AC-1)",
  );
});
