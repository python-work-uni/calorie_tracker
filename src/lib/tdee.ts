// Metric-only TDEE calculator (AC-28, AC-29, AC-30).
// Pure functions; no I/O. Types are erasable-only so the acceptance tests
// can import this module directly under Node's type stripping.

export type GoalKind = "limit" | "surplus";

export interface TdeeProfile {
  gender: "male" | "female";
  ageYears: number;
  weightKg: number;
  heightCm: number;
  activityMultiplier: number;
  bodyFatPercent?: number;
}

export interface MacroSplit {
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface TdeeTab {
  kcal: number;
  splits: {
    moderateCarb: MacroSplit;
    lowerCarb: MacroSplit;
    higherCarb: MacroSplit;
  };
}

export interface TdeeResult {
  bmr: number;
  tdeeByActivity: {
    sedentary: number;
    light: number;
    moderate: number;
    heavy: number;
    athlete: number;
  };
  weeklyMaintenanceKcal: number;
  tabs: {
    maintenance: TdeeTab;
    cutting: TdeeTab;
    bulking: TdeeTab;
  };
  bmi: { value: number; classification: string };
  idealWeightKg: {
    devine: number;
    hamwi: number;
    robinson: number;
    miller: number;
  };
  maxMuscularPotentialKg: number;
}

export interface GoalSelection {
  tab?: "maintenance" | "cutting" | "bulking";
  split?: "moderateCarb" | "lowerCarb" | "higherCarb";
  customOffsetKcal?: number;
}

export interface DailyGoal {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  kind: GoalKind;
}

const ACTIVITY = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  heavy: 1.725,
  athlete: 1.9,
} as const;

// Energy shares (protein/carbs/fat) per split, per SPEC AC-29.
const SPLITS: Record<string, { protein: number; carbs: number; fat: number }> = {
  moderateCarb: { protein: 0.3, carbs: 0.35, fat: 0.35 },
  lowerCarb: { protein: 0.4, carbs: 0.2, fat: 0.4 },
  higherCarb: { protein: 0.3, carbs: 0.5, fat: 0.2 },
};

function splitGrams(kcal: number, shares: { protein: number; carbs: number; fat: number }): MacroSplit {
  return {
    proteinG: (kcal * shares.protein) / 4,
    carbsG: (kcal * shares.carbs) / 4,
    fatG: (kcal * shares.fat) / 9,
  };
}

function tabFor(kcal: number): TdeeTab {
  return {
    kcal,
    splits: {
      moderateCarb: splitGrams(kcal, SPLITS.moderateCarb),
      lowerCarb: splitGrams(kcal, SPLITS.lowerCarb),
      higherCarb: splitGrams(kcal, SPLITS.higherCarb),
    },
  };
}

function bmiClassification(bmi: number): string {
  if (bmi < 18.5) return "underweight";
  if (bmi < 25) return "normal";
  if (bmi < 30) return "overweight";
  return "obese";
}

export function calculateTdee(profile: TdeeProfile): TdeeResult {
  if (profile.gender !== "male" && profile.gender !== "female") {
    throw new Error("gender must be male or female");
  }
  if (!Number.isFinite(profile.weightKg) || profile.weightKg <= 0) {
    throw new Error("weightKg must be a positive number");
  }
  if (!Number.isFinite(profile.heightCm) || profile.heightCm <= 0) {
    throw new Error("heightCm must be a positive number");
  }
  if (!Number.isFinite(profile.ageYears) || profile.ageYears <= 0) {
    throw new Error("ageYears must be a positive number");
  }
  if (
    profile.bodyFatPercent !== undefined &&
    (!Number.isFinite(profile.bodyFatPercent) ||
      profile.bodyFatPercent <= 0 ||
      profile.bodyFatPercent >= 100)
  ) {
    throw new Error("bodyFatPercent must be between 0 and 100 exclusive");
  }
  const activity = profile.activityMultiplier;
  if (!Number.isFinite(activity) || activity <= 0) {
    throw new Error("activityMultiplier must be a positive number");
  }

  const { weightKg, heightCm, ageYears } = profile;
  let bmr: number;
  if (profile.bodyFatPercent !== undefined) {
    // Katch-McArdle: BMR = 370 + 21.6 * lean mass (kg)
    const leanMassKg = weightKg * (1 - profile.bodyFatPercent / 100);
    bmr = 370 + 21.6 * leanMassKg;
  } else {
    // Mifflin-St Jeor
    const base = 10 * weightKg + 6.25 * heightCm - 5 * ageYears;
    bmr = profile.gender === "male" ? base + 5 : base - 161;
  }

  const tdeeByActivity = {
    sedentary: bmr * ACTIVITY.sedentary,
    light: bmr * ACTIVITY.light,
    moderate: bmr * ACTIVITY.moderate,
    heavy: bmr * ACTIVITY.heavy,
    athlete: bmr * ACTIVITY.athlete,
  };
  const maintenance = bmr * activity;

  const bmiValue = weightKg / Math.pow(heightCm / 100, 2);

  // Ideal-weight formulas (standard published variants, per 5ft base).
  const inchesOver5ft = heightCm / 2.54 - 60;
  const male = profile.gender === "male";
  const idealWeightKg = {
    devine: (male ? 50 : 45.5) + 2.3 * inchesOver5ft,
    // Hamwi: men 48.1kg + 2.7kg/in over 5ft; women 45.36kg (100lb) +
    // 2.268kg/in (5lb/in) — matches tdeecalculator.net (verified live
    // 2026-12-15: female 165cm -> 56kg; male 180cm -> 77kg).
    hamwi: male
      ? 48.1 + 2.7 * inchesOver5ft
      : 45.36 + 2.26796 * inchesOver5ft,
    robinson: (male ? 52 : 49) + (male ? 1.9 : 1.7) * inchesOver5ft,
    miller: (male ? 56.2 : 53.1) + (male ? 1.41 : 1.36) * inchesOver5ft,
  };

  // Berkhan maximum muscular potential, as displayed by
  // tdeecalculator.net: body weight at 5% body fat = height(cm) - 100
  // for male profiles (verified live 2026-12-15 at 160/170/180/190/200cm
  // -> 60/70/80/90/100kg). The site shows no such section for female
  // profiles; the same height-based value is returned so AC-29's output
  // is always present. (Supersedes the shape-only A8 encoding.)
  const maxMuscularPotentialKg = heightCm - 100;

  return {
    bmr,
    tdeeByActivity,
    weeklyMaintenanceKcal: maintenance * 7,
    tabs: {
      maintenance: tabFor(maintenance),
      cutting: tabFor(maintenance - 500),
      bulking: tabFor(maintenance + 500),
    },
    bmi: { value: bmiValue, classification: bmiClassification(bmiValue) },
    idealWeightKg,
    maxMuscularPotentialKg,
  };
}

export function goalFromSelection(result: TdeeResult, selection: GoalSelection): DailyGoal {
  if (selection.customOffsetKcal !== undefined) {
    const kcal = result.tabs.maintenance.kcal + selection.customOffsetKcal;
    const grams = splitGrams(kcal, SPLITS.moderateCarb);
    return {
      kcal,
      proteinG: grams.proteinG,
      carbsG: grams.carbsG,
      fatG: grams.fatG,
      kind: selection.customOffsetKcal > 0 ? "surplus" : "limit",
    };
  }
  const tabName = selection.tab ?? "maintenance";
  const splitName = selection.split ?? "moderateCarb";
  const tab = result.tabs[tabName];
  const split = tab.splits[splitName];
  return {
    kcal: tab.kcal,
    proteinG: split.proteinG,
    carbsG: split.carbsG,
    fatG: split.fatG,
    kind: tabName === "bulking" ? "surplus" : "limit",
  };
}

export const ACTIVITY_LEVELS = [
  { key: "sedentary", label: "Sedentary (office job)", multiplier: 1.2 },
  { key: "light", label: "Light exercise (1-2 days/week)", multiplier: 1.375 },
  { key: "moderate", label: "Moderate exercise (3-5 days/week)", multiplier: 1.55 },
  { key: "heavy", label: "Heavy exercise (6-7 days/week)", multiplier: 1.725 },
  { key: "athlete", label: "Athlete (2x per day)", multiplier: 1.9 },
] as const;
