// Grams-first portion scaling with quantity fallback (AC-19).

export interface ScalableEntry {
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  grams?: number | null;
  quantity?: number | null;
  unit?: string | null;
}

function scaledBy<T extends ScalableEntry>(entry: T, factor: number): T {
  return {
    ...entry,
    kcal: entry.kcal * factor,
    proteinG: entry.proteinG * factor,
    carbsG: entry.carbsG * factor,
    fatG: entry.fatG * factor,
  };
}

export function scaleByGrams<T extends ScalableEntry>(
  entry: T,
  newGrams: number
): T {
  if (entry.grams === null || entry.grams === undefined || entry.grams <= 0) {
    throw new Error("scaleByGrams requires an entry with positive grams");
  }
  if (!Number.isFinite(newGrams) || newGrams <= 0) {
    throw new Error("newGrams must be a positive number");
  }
  const out = scaledBy(entry, newGrams / entry.grams);
  return { ...out, grams: newGrams };
}

export function scaleByQuantity<T extends ScalableEntry>(
  entry: T,
  multiplier: number
): T {
  if (!Number.isFinite(multiplier) || multiplier <= 0) {
    throw new Error("multiplier must be a positive number");
  }
  const out = scaledBy(entry, multiplier);
  if (entry.quantity !== null && entry.quantity !== undefined) {
    return { ...out, quantity: entry.quantity * multiplier };
  }
  return out;
}
