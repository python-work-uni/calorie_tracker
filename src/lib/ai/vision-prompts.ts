// Phase 3 vision prompt builders (P3-T1, AC-11/AC-15/AC-16/AC-23/AC-34).
// Pure string builders: Australia, per-100g labels, kJ / 4.184, and the
// active My Food Defaults for meal photos. Missing/unreadable label values
// must stay null and never be invented.

export interface VisionFoodDefaults {
  meatVegDefault?: string;
  riceDefault?: string;
  extraRules?: string;
}

function defaultsBlock(foodDefaults?: VisionFoodDefaults | null): string {
  const meatVeg = foodDefaults?.meatVegDefault?.trim() || "raw";
  const rice = foodDefaults?.riceDefault?.trim() || "cooked";
  const lines = [
    `My Food Defaults: meat and vegetables are measured ${meatVeg} unless the user specifies otherwise.`,
    `For rice: jasmine white rice is measured ${rice} unless the user specifies otherwise.`,
  ];
  const extra = foodDefaults?.extraRules?.trim();
  if (extra) lines.push(`Extra personal rules: ${extra}`);
  return lines.join("\n");
}

export function buildLabelPrompt(input: { gramsEaten: number; note?: string | null }): string {
  const parts = [
    "You are reading an Australian Nutrition Information Panel from a photograph.",
    "Extract per-100g values: energy, protein, carbs (carbohydrate), and fat, plus the optional product name, brand, and default serving grams.",
    "Australian labels often give energy in kJ per 100g. Convert energy to kcal with kJ / 4.184 (4.184 kJ per kcal).",
    "Only four nutrients are tracked: kcalPer100g, proteinPer100g, carbsPer100g, fatPer100g (metric grams per 100g).",
    "If a field is unreadable, missing, or uncertain, return null for it, list it in unreadableFields or lowConfidenceFields, and never invent or guess a number.",
    `The user ate ${input.gramsEaten} g of this product. Keep the nutrition per 100g in the response; the app scales it by grams.`,
    'Return ONLY JSON: {"name":"string","brand":string|null,"energyKjPer100g":number|null,"kcalPer100g":number|null,"proteinPer100g":number|null,"carbsPer100g":number|null,"fatPer100g":number|null,"defaultServingGrams":number|null,"assumptionNote":"short string","unreadableFields":[string],"lowConfidenceFields":[string]}',
    "The assumptionNote must mention the Australian label and the kJ / 4.184 conversion where applicable.",
  ];
  if (input.note && input.note.trim()) parts.push(`User note:\n${input.note}`);
  return parts.join("\n\n");
}

export function buildMealPhotoPrompt(input: {
  note?: string | null;
  photoCount: number;
  foodDefaults?: VisionFoodDefaults | null;
}): string {
  const parts = [
    "You are estimating a meal from photographs for a personal calorie tracker in Australia.",
    "Use strict metric units only: kcal for energy and grams (g) for protein, carbs and fat.",
    "Only four nutrients are tracked: kcal, proteinG, carbsG, fatG. Never return kJ values; if a label or packaging shows kJ, convert energy as kJ / 4.184 (4.184 kJ per kcal).",
    defaultsBlock(input.foodDefaults),
    `The user supplied ${input.photoCount} meal photo${input.photoCount === 1 ? "" : "s"}.`,
    'Return ONLY JSON: {"items":[{"name":"string","kcal":number,"proteinG":number,"carbsG":number,"fatG":number,"grams":number,"quantity":null,"unit":null,"assumptionNote":"short string"}]}',
    "Give each item either a positive grams amount XOR a positive quantity plus a non-empty unit (for example 2 eggs).",
    "Return between 1 and 20 items, one per distinct food. Every item needs a non-blank assumptionNote stating what you assumed.",
    "If a required value cannot be determined, return null rather than inventing a number.",
  ];
  if (input.note && input.note.trim()) parts.push(`User note:\n${input.note}`);
  return parts.join("\n\n");
}
