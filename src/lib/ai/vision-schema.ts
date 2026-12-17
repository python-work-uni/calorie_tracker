// Phase 3 vision request/response validation and scaling (P3-T1/P3-T2,
// AC-11/AC-14/AC-15/AC-23/AC-34; U3/U5).

import { validateEstimatedItems, type EstimatedItem } from "./schema.ts";

export const PHOTO_MAX_COUNT = 4;
export const PHOTO_MAX_BYTES = 1_048_576;
export const PHOTO_MAX_TOTAL_BYTES = 3_670_016;
export const PHOTO_NOTE_MAX_CHARS = 1000;
export const ALLOWED_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export interface ValidatedPhoto {
  mimeType: string;
  dataBase64: string;
  sizeBytes: number;
}

export interface ValidatedPhotoRequest {
  mode: "label" | "meal";
  photos: ValidatedPhoto[];
  gramsEaten?: number;
  note?: string;
}

export interface LabelExtraction {
  name: string;
  brand: string | null;
  energyKjPer100g: number | null;
  kcalPer100g: number | null;
  proteinPer100g: number | null;
  carbsPer100g: number | null;
  fatPer100g: number | null;
  defaultServingGrams: number;
  assumptionNote: string;
  unreadableFields: string[];
  lowConfidenceFields: string[];
}

export interface ScaledLabelItem {
  name: string;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  grams: number;
  quantity: null;
  unit: null;
  assumptionNote: string;
}

export interface LabelPantryCandidate {
  name: string;
  brand: string | null;
  barcode: null;
  kcalPer100g: number | null;
  proteinPer100g: number | null;
  carbsPer100g: number | null;
  fatPer100g: number | null;
  defaultServingGrams: number;
  assumptionNote: string;
}

export interface ScaledLabelResult {
  item: ScaledLabelItem;
  flaggedFields: string[];
  hasMissingRequiredValues: boolean;
  pantryCandidate: LabelPantryCandidate;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function finiteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function base64ApproxBytes(dataBase64: string): number {
  const trimmed = dataBase64.replace(/\s+/g, "");
  const padding = trimmed.endsWith("==") ? 2 : trimmed.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((trimmed.length * 3) / 4) - padding);
}

export function validatePhotoRequest(payload: unknown): ValidatedPhotoRequest {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Photo request must be an object.");
  }
  const p = payload as Record<string, unknown>;
  const mode = p.mode === "label" || p.mode === "meal" ? p.mode : null;
  if (!mode) throw new Error('Photo mode must be "label" or "meal".');

  if (!Array.isArray(p.photos) || p.photos.length < 1 || p.photos.length > PHOTO_MAX_COUNT) {
    throw new Error(`Provide between 1 and ${PHOTO_MAX_COUNT} photos (U5).`);
  }

  let totalBytes = 0;
  const photos: ValidatedPhoto[] = p.photos.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("Each photo must be an object.");
    }
    const item = raw as Record<string, unknown>;
    const mimeType = typeof item.mimeType === "string" ? item.mimeType.trim().toLowerCase() : "";
    if (!ALLOWED_PHOTO_MIME_TYPES.includes(mimeType as (typeof ALLOWED_PHOTO_MIME_TYPES)[number])) {
      throw new Error("Photos must be image/jpeg, image/png, or image/webp.");
    }
    const dataBase64 = typeof item.dataBase64 === "string" ? item.dataBase64 : "";
    if (!dataBase64.trim()) throw new Error("Each photo must include base64 image data.");
    const decodedBytes = base64ApproxBytes(dataBase64);
    const declaredBytes =
      item.sizeBytes === undefined || item.sizeBytes === null
        ? null
        : typeof item.sizeBytes === "number" && Number.isFinite(item.sizeBytes)
          ? item.sizeBytes
          : NaN;
    if (declaredBytes !== null && (Number.isNaN(declaredBytes) || declaredBytes <= 0)) {
      throw new Error("Each photo must be non-empty.");
    }
    if (decodedBytes <= 0) throw new Error("Each photo must be non-empty.");
    // Never trust a client-supplied sizeBytes over the actual decoded payload:
    // both the encoded bytes and the claimed size must fit the U5 budget.
    const sizeBytes = Math.max(decodedBytes, declaredBytes ?? 0);
    if (sizeBytes > PHOTO_MAX_BYTES) {
      throw new Error("Each photo must be at most 1 MB after compression (U5).");
    }
    totalBytes += sizeBytes;
    return { mimeType, dataBase64, sizeBytes };
  });
  if (totalBytes > PHOTO_MAX_TOTAL_BYTES) {
    throw new Error("Combined photos must be at most 3.5 MB (U5).");
  }

  let note: string | undefined;
  if (p.note !== undefined && p.note !== null) {
    if (typeof p.note !== "string") throw new Error("Photo note must be a string.");
    if (p.note.length > PHOTO_NOTE_MAX_CHARS) {
      throw new Error("Photo note must be at most 1000 characters (U5).");
    }
    note = p.note;
  }

  let gramsEaten: number | undefined;
  if (mode === "label") {
    if (typeof p.gramsEaten !== "number" || !Number.isFinite(p.gramsEaten) || p.gramsEaten <= 0) {
      throw new Error("Label mode requires a positive grams eaten value.");
    }
    gramsEaten = p.gramsEaten;
  } else if (p.gramsEaten !== undefined && p.gramsEaten !== null) {
    if (typeof p.gramsEaten !== "number" || !Number.isFinite(p.gramsEaten) || p.gramsEaten <= 0) {
      throw new Error("Grams eaten must be a positive number when provided.");
    }
    gramsEaten = p.gramsEaten;
  }

  return {
    mode,
    photos,
    ...(gramsEaten !== undefined ? { gramsEaten } : {}),
    ...(note !== undefined ? { note } : {}),
  };
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
}

export function validateLabelExtraction(payload: unknown): LabelExtraction {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Label extraction must be an object.");
  }
  const p = payload as Record<string, unknown>;
  const name = typeof p.name === "string" ? p.name.trim() : "";
  if (!name) throw new Error("Label product name must be non-empty.");
  const assumptionNote = typeof p.assumptionNote === "string" ? p.assumptionNote.trim() : "";
  if (!assumptionNote) throw new Error("Label assumptionNote must be non-empty (AC-15).");

  const brand =
    typeof p.brand === "string" && p.brand.trim() ? p.brand.trim() : null;

  const optionalNutrient = (value: unknown, field: string): number | null => {
    if (value === null || value === undefined) return null;
    if (!finiteNonNegative(value)) {
      throw new Error(`Label field "${field}" must be a finite non-negative number or null.`);
    }
    return value;
  };

  const energyKj = optionalNutrient(p.energyKjPer100g, "energyKjPer100g");
  let kcal = optionalNutrient(p.kcalPer100g, "kcalPer100g");
  if (kcal === null && energyKj !== null) {
    kcal = energyKj / 4.184;
  }

  const protein = optionalNutrient(p.proteinPer100g, "proteinPer100g");
  const carbs = optionalNutrient(p.carbsPer100g, "carbsPer100g");
  const fat = optionalNutrient(p.fatPer100g, "fatPer100g");

  let defaultServingGrams = 100;
  if (p.defaultServingGrams !== undefined && p.defaultServingGrams !== null) {
    if (
      typeof p.defaultServingGrams !== "number" ||
      !Number.isFinite(p.defaultServingGrams) ||
      p.defaultServingGrams <= 0
    ) {
      throw new Error("defaultServingGrams must be a positive number.");
    }
    defaultServingGrams = p.defaultServingGrams;
  }

  return {
    name,
    brand,
    energyKjPer100g: energyKj,
    kcalPer100g: kcal,
    proteinPer100g: protein,
    carbsPer100g: carbs,
    fatPer100g: fat,
    defaultServingGrams,
    assumptionNote,
    unreadableFields: stringList(p.unreadableFields),
    lowConfidenceFields: stringList(p.lowConfidenceFields),
  };
}

const NUTRIENT_FIELD_MAP: Array<{
  key: "kcal" | "proteinG" | "carbsG" | "fatG";
  per100: "kcalPer100g" | "proteinPer100g" | "carbsPer100g" | "fatPer100g";
  aliases: string[];
}> = [
  {
    key: "kcal",
    per100: "kcalPer100g",
    aliases: ["kcalPer100g", "energyKjPer100g", "kcal", "energyKj", "energy"],
  },
  {
    key: "proteinG",
    per100: "proteinPer100g",
    aliases: ["proteinPer100g", "proteinG", "protein"],
  },
  {
    key: "carbsG",
    per100: "carbsPer100g",
    aliases: ["carbsPer100g", "carbsG", "carbs", "carbohydrate", "carbohydrates"],
  },
  {
    key: "fatG",
    per100: "fatPer100g",
    aliases: ["fatPer100g", "fatG", "fat"],
  },
];

function listHasField(list: string[], names: string[]): boolean {
  const normalized = new Set(list.map((entry) => entry.trim().toLowerCase()));
  return names.some((name) => normalized.has(name.toLowerCase()));
}

export function scaleLabelToItem(label: LabelExtraction, gramsEaten: number): ScaledLabelResult {
  if (typeof gramsEaten !== "number" || !Number.isFinite(gramsEaten) || gramsEaten <= 0) {
    throw new Error("gramsEaten must be a positive number.");
  }
  const ratio = gramsEaten / 100;
  const scale = (value: number | null) => (value === null ? null : round1(value * ratio));

  const item: ScaledLabelItem = {
    name: label.name,
    kcal: scale(label.kcalPer100g),
    proteinG: scale(label.proteinPer100g),
    carbsG: scale(label.carbsPer100g),
    fatG: scale(label.fatPer100g),
    grams: gramsEaten,
    quantity: null,
    unit: null,
    assumptionNote: label.assumptionNote,
  };
  const pantryCandidate: LabelPantryCandidate = {
    name: label.name,
    brand: label.brand,
    barcode: null,
    kcalPer100g: label.kcalPer100g,
    proteinPer100g: label.proteinPer100g,
    carbsPer100g: label.carbsPer100g,
    fatPer100g: label.fatPer100g,
    defaultServingGrams: label.defaultServingGrams,
    assumptionNote: label.assumptionNote,
  };

  const flaggedSet = new Set<string>();
  let missing = false;
  for (const field of NUTRIENT_FIELD_MAP) {
    const value = label[field.per100];
    const unreadable =
      listHasField(label.unreadableFields, [field.per100, field.key, ...field.aliases]);
    const lowConfidence =
      listHasField(label.lowConfidenceFields, [field.per100, field.key, ...field.aliases]);
    if (value === null || unreadable) {
      // An unreadable field is never invented or trusted from a numeric guess:
      // keep both the scaled item and per-100g pantry metadata null.
      flaggedSet.add(field.key);
      missing = true;
      item[field.key] = null;
      pantryCandidate[field.per100] = null;
    } else if (lowConfidence) {
      flaggedSet.add(field.key);
    }
  }

  return {
    item,
    flaggedFields: [...flaggedSet],
    hasMissingRequiredValues: missing,
    pantryCandidate,
  };
}

export function validateMealPhotoItems(payload: unknown): EstimatedItem[] {
  return validateEstimatedItems(payload);
}
