// Strict validation/normalization of AI estimation payloads (P2-T3).
// Metric-only four nutrients (AC-23); 1..20 items (U5); positive grams XOR
// quantity+unit; non-blank name and assumptionNote (AC-15). Invalid payloads
// throw so the AI client can retry once on the fallback provider (AC-34).

export interface EstimatedItem {
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  grams: number | null;
  quantity: number | null;
  unit: string | null;
  assumptionNote: string;
}

export function kjToKcal(kj: number): number {
  return kj / 4.184;
}

function nonNegativeFinite(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`AI item field "${field}" must be a finite non-negative number.`);
  }
  return value;
}

function validateItem(raw: unknown): EstimatedItem {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("AI item must be an object.");
  }
  const item = raw as Record<string, unknown>;

  const name = typeof item.name === "string" ? item.name.trim() : "";
  if (!name) throw new Error("AI item name must be non-empty.");
  const assumptionNote =
    typeof item.assumptionNote === "string" ? item.assumptionNote.trim() : "";
  if (!assumptionNote) throw new Error("AI item assumptionNote must be non-empty (AC-15).");

  const kcal = nonNegativeFinite(item.kcal, "kcal");
  const proteinG = nonNegativeFinite(item.proteinG, "proteinG");
  const carbsG = nonNegativeFinite(item.carbsG, "carbsG");
  const fatG = nonNegativeFinite(item.fatG, "fatG");

  const hasGrams = item.grams !== undefined && item.grams !== null;
  const hasQuantity = item.quantity !== undefined && item.quantity !== null;
  const unit =
    typeof item.unit === "string" && item.unit.trim().length > 0 ? item.unit.trim() : null;

  let grams: number | null = null;
  let quantity: number | null = null;
  if (hasGrams) {
    if (typeof item.grams !== "number" || !Number.isFinite(item.grams) || item.grams <= 0) {
      throw new Error("AI item grams must be a positive number.");
    }
    if (hasQuantity || unit !== null) {
      throw new Error("AI item must use grams XOR quantity+unit, not both.");
    }
    grams = item.grams;
  } else {
    if (!hasQuantity || typeof item.quantity !== "number" || !Number.isFinite(item.quantity) || item.quantity <= 0) {
      throw new Error("AI item without grams must give a positive quantity.");
    }
    if (unit === null) {
      throw new Error("AI item without grams must give a non-empty unit.");
    }
    quantity = item.quantity;
  }

  return { name, kcal, proteinG, carbsG, fatG, grams, quantity, unit, assumptionNote };
}

export function validateEstimatedItems(payload: unknown): EstimatedItem[] {
  const rawItems: unknown = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object"
      ? (payload as { items?: unknown }).items
      : undefined;
  if (!Array.isArray(rawItems)) throw new Error("AI payload must contain an items array.");
  if (rawItems.length < 1 || rawItems.length > 20) {
    throw new Error("AI payload must contain between 1 and 20 items (U5).");
  }
  return rawItems.map(validateItem);
}

export function validateCorrectedItem(payload: unknown): EstimatedItem {
  const items = validateEstimatedItems(payload);
  if (items.length !== 1) throw new Error("A correction must produce exactly 1 item (AC-20).");
  return items[0];
}

const NO_WEB_RESULT_CLAUSE = "No web result was found, so this is an AI-only estimate.";

export function appendNoWebResultClause<T extends { assumptionNote: string }>(items: T[]): T[] {
  return items.map((item) =>
    /no web result/i.test(item.assumptionNote)
      ? { ...item }
      : { ...item, assumptionNote: `${item.assumptionNote} ${NO_WEB_RESULT_CLAUSE}` },
  );
}
