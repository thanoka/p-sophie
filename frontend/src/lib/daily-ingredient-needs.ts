import { dateOnly, normalizeUnit, numeric } from "../features/sophie-ai-experiment/supabaseDataAdapter";
import type { DailyIngredient, DailyPrediction } from "./daily-forecast-contract";
type Row = Record<string, unknown>;

export function dailyIngredientNeeds(predictions: DailyPrediction[], bom: Row[], masters: Row[], snapshots: Row[], asOfDate: string) {
  const warnings = new Set<string>();
  const totals = new Map<string, number>();
  for (const row of predictions) totals.set(row.menuSkuId, (totals.get(row.menuSkuId) ?? 0) + row.quantity);
  const missingRecipes = [...totals.keys()].filter(id => !bom.some(row => row.Menu_SKU_ID === id));
  if (missingRecipes.length) warnings.add(`Recipes missing for: ${missingRecipes.join(", ")}. Ingredient demand is incomplete.`);
  const ingredientIds = new Set(bom.filter(row => totals.has(String(row.Menu_SKU_ID))).map(row => String(row.Ingredient_SKU_ID)));
  const ingredients: DailyIngredient[] = [...ingredientIds].sort().map(id => {
    const candidates = masters.filter(row => row.SKU_ID === id);
    const master = candidates.length === 1 ? candidates[0] : undefined;
    let unit = "", demand: number | null = missingRecipes.length ? null : 0;
    try { unit = normalizeUnit(master?.Base_Unit); } catch { demand = null; }
    for (const line of bom.filter(row => row.Ingredient_SKU_ID === id && totals.has(String(row.Menu_SKU_ID)))) {
      try {
        const quantity = numeric(line.Quantity);
        if (quantity === null || quantity < 0 || normalizeUnit(line.UOM) !== unit) throw Error();
        if (demand !== null) demand += totals.get(String(line.Menu_SKU_ID))! * quantity;
      } catch { demand = null; warnings.add(`${id}: recipe quantity or base unit needs review.`); }
    }
    const stockRows = snapshots.filter(row => row.SKU_ID === id && dateOnly(row.Date) === asOfDate);
    let stock: number | null = null;
    try {
      if (stockRows.length !== 1 || normalizeUnit(stockRows[0].Base_Unit) !== unit) throw Error();
      stock = numeric(stockRows[0].Closing_Stock);
      if (stock === null || stock < 0) throw Error();
    } catch { stock = null; warnings.add(`${id}: exact stock snapshot unavailable for ${asOfDate}.`); }
    let unitCost: number | null = null;
    try { const cost = numeric(master?.Cost_Per_Base_Unit); unitCost = cost !== null && cost >= 0 ? cost : null; } catch { /* Keep unavailable. */ }
    return { id, name: typeof master?.SKU_Name === "string" ? master.SKU_Name : id, unit,
      demand, stock, shortage: demand !== null && stock !== null ? Math.max(0, demand - stock) : null,
      supplier: typeof master?.Supplier_Name === "string" ? master.Supplier_Name : null, unitCost };
  });
  return { ingredients, warnings: [...warnings] };
}
