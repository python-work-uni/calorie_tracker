// Explicit user-supplied values in natural-language text (P2-T3, AC-9).
// Values the user stated verbatim (e.g. "protein bar 210 kcal 20g P") are
// locked exactly (U3: 0% tolerance) over the AI estimate for the first item.
// Also extracts partial values to prefill Manual Entry when AI fails (AC-34).

export interface ExplicitValues {
  kcal?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  grams?: number;
}

const NUM = "(\\d+(?:\\.\\d+)?)";

function firstMatch(text: string, pattern: RegExp): number | undefined {
  const m = text.match(pattern);
  if (!m) return undefined;
  const value = Number(m[1]);
  return Number.isFinite(value) ? value : undefined;
}

// A standalone "<n>g" amount that is not a macro marker such as "20g P" or
// "25g protein". The first such figure is treated as the item's grams.
function standaloneGrams(text: string): number | undefined {
  const pattern = new RegExp(`${NUM}\\s*g\\b`, "gi");
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    const rest = text.slice(pattern.lastIndex);
    if (/^\s*(?:protein|carbs?|carbohydrates?|fat|p|c|f)\b/i.test(rest)) continue;
    const value = Number(m[1]);
    return Number.isFinite(value) ? value : undefined;
  }
  return undefined;
}

export function parseExplicitValues(text: string): ExplicitValues {
  const out: ExplicitValues = {};
  if (typeof text !== "string") return out;

  const kcal = firstMatch(text, new RegExp(`${NUM}\\s*kcal\\b`, "i"));
  if (kcal !== undefined) out.kcal = kcal;
  const proteinG = firstMatch(text, new RegExp(`${NUM}\\s*g\\s*(?:protein|p\\b)`, "i"));
  if (proteinG !== undefined) out.proteinG = proteinG;
  const carbsG = firstMatch(text, new RegExp(`${NUM}\\s*g\\s*(?:carbs?|carbohydrates?|c\\b)`, "i"));
  if (carbsG !== undefined) out.carbsG = carbsG;
  const fatG = firstMatch(text, new RegExp(`${NUM}\\s*g\\s*(?:fat|f\\b)`, "i"));
  if (fatG !== undefined) out.fatG = fatG;
  const grams = standaloneGrams(text);
  if (grams !== undefined) out.grams = grams;
  return out;
}

export function applyExplicitValues<T extends object>(items: T[], explicit: ExplicitValues): T[] {
  if (!explicit || items.length === 0) return items.map((item) => ({ ...item }));
  return items.map((item, index) => {
    if (index !== 0) return { ...item };
    const next: Record<string, unknown> = { ...(item as Record<string, unknown>) };
    if (explicit.kcal !== undefined) next.kcal = explicit.kcal;
    if (explicit.proteinG !== undefined) next.proteinG = explicit.proteinG;
    if (explicit.carbsG !== undefined) next.carbsG = explicit.carbsG;
    if (explicit.fatG !== undefined) next.fatG = explicit.fatG;
    if (explicit.grams !== undefined) {
      next.grams = explicit.grams;
      next.quantity = null;
      next.unit = null;
    }
    return next as T;
  });
}

export function extractPartialManualValues(text: string): ExplicitValues {
  return parseExplicitValues(text);
}
