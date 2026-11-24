import type { Menu, Snapshot } from "./mockData";

const EPS = 1e-9;
const round = (value: number) => Math.round(value * 1e6) / 1e6;
export const formatQuantity = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(value);
const positive = (n: number) => Number.isFinite(n) && n > 0;

export function analyzeSnapshot(data: Snapshot) {
  const warnings = [...(data.notes ?? [])];
  const ingredients = new Map(data.ingredients.map(item => [item.id, item]));
  if (ingredients.size !== data.ingredients.length) throw new Error("Duplicate ingredient IDs");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.asOf) || !Number.isFinite(Date.parse(data.asOf)) || !positive(data.horizonDays)) throw new Error("Invalid snapshot date or horizon");
  const recipes = new Map<string, Menu["recipe"]>();
  const invalidMenus = new Set<string>();
  if (new Set(data.menu.map(item => item.id)).size !== data.menu.length) throw new Error("Duplicate menu IDs");
  for (const menu of data.menu) {
    // Aggregate duplicate lines before finding the bottleneck.
    const combined = new Map<string, Menu["recipe"][number]>();
    const valid = menu.complete && menu.recipe.length > 0 && menu.recipe.every(line => {
      const ingredient = ingredients.get(line.ingredientId);
      return ingredient && ingredient.unit === line.unit && positive(line.quantity);
    });
    if (!valid) { invalidMenus.add(menu.id); warnings.push(["{1}: Incomplete BOM or unit mismatch; this menu is excluded", menu.name]); continue; }
    for (const line of menu.recipe) combined.set(line.ingredientId, { ...line, quantity: (combined.get(line.ingredientId)?.quantity ?? 0) + line.quantity });
    recipes.set(menu.id, [...combined.values()]);
  }
  const available: Record<string, number> = Object.fromEntries(data.ingredients.map(item => [item.id, 0]));
  const demand: Record<string, number> = { ...available };
  let completeDemand = !data.incompleteForecastCoverage;
  let excludedBatches = 0;
  const seenBatches = new Set<string>();
  const validBatches = data.batches.filter(batch => {
    if (seenBatches.has(batch.id)) throw new Error("Duplicate batch IDs");
    seenBatches.add(batch.id);
    if (!ingredients.has(batch.ingredientId) || !Number.isFinite(batch.quantity) || batch.quantity < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(batch.expiry) || !Number.isFinite(Date.parse(batch.expiry))) throw new Error(`Invalid batch: ${batch.id}`);
    if (batch.expiry < data.asOf) { excludedBatches++; return false; }
    available[batch.ingredientId] = round(available[batch.ingredientId] + batch.quantity);
    return batch.quantity > 0;
  });
  for (const forecast of data.forecast) {
    const recipe = recipes.get(forecast.menuId);
    if (!recipe || !Number.isFinite(forecast.plates) || forecast.plates < 0) { completeDemand = false; warnings.push(["Forecast {1}: Missing validated BOM or invalid quantity", forecast.menuId]); continue; }
    for (const line of recipe) demand[line.ingredientId] = round(demand[line.ingredientId] + line.quantity * forecast.plates);
  }
  if (!completeDemand) warnings.push(["Incomplete ingredient demand: purchasing and production suggestions are paused."]);
  const stock = data.ingredients.map(item => {
    const coverDays = item.leadDays + item.reviewDays + item.safetyDays;
    const validPolicy = [item.leadDays, item.reviewDays, item.safetyDays].every(n => Number.isFinite(n) && n >= 0) && positive(item.packSize) && Number.isInteger(item.minimumPacks) && item.minimumPacks >= 0 && coverDays <= data.horizonDays;
    if (!validPolicy) warnings.push(["{1}: Check lead/review/safety days, MOQ, and forecast coverage before purchasing", item.name]);
    const needDays = data.demandWindow === "horizon" ? data.horizonDays : coverDays;
    const need = demand[item.id] / data.horizonDays * needDays;
    const shortage = validPolicy ? Math.max(0, round(need - available[item.id])) : 0;
    const packs = completeDemand && validPolicy && shortage > 0 ? Math.max(item.minimumPacks, Math.ceil(shortage / item.packSize - EPS)) : 0;
    return { ...item, available: available[item.id], demand: demand[item.id], need: validPolicy ? round(need) : null, needDays, coverDays, shortage, packs, orderQuantity: round(packs * item.packSize), excess: Math.max(0, round(available[item.id] - demand[item.id])), validPolicy };
  });
  const shortages = stock.filter(item => item.shortage > 0);
  // Demo rule, explicitly labelled in UI: stock > 2x demand for the same horizon.
  const surplus = stock.filter(item => item.demand > EPS && item.available > item.demand * 2 + EPS);
  const surplusIds = new Set(surplus.map(item => item.id));
  const expiring = validBatches.filter(batch => Date.parse(batch.expiry) - Date.parse(data.asOf) <= 3 * 86400000).sort((a, b) => a.expiry.localeCompare(b.expiry));
  // Reserve the full forecast first, then share the remaining stock across one extra-production plan.
  const remaining = Object.fromEntries(stock.map(item => [item.id, Math.max(0, round(item.available - item.demand))]));
  const capacity = (recipe: Menu["recipe"], pool: Record<string, number>) => Math.max(0, Math.floor(Math.min(...recipe.map(line => (pool[line.ingredientId] ?? 0) / line.quantity)) + EPS));
  const menuPlan = data.menu.filter(menu => !invalidMenus.has(menu.id) && menu.recipe.some(line => surplusIds.has(line.ingredientId))).map(menu => {
    const recipe = recipes.get(menu.id)!;
    const standalone = capacity(recipe, available);
    const before = { ...remaining };
    // One deterministic greedy plan, capped at ten extra plates/menu; not an optimizer.
    const plates = completeDemand ? Math.min(10, capacity(recipe, remaining)) : 0;
    const lines = recipe.map(line => {
      const ingredient = ingredients.get(line.ingredientId)!;
      const used = round(plates * line.quantity);
      remaining[line.ingredientId] = Math.max(0, round(remaining[line.ingredientId] - used));
      return { ...line, name: ingredient.name, before: before[line.ingredientId], used, after: remaining[line.ingredientId] };
    });
    const limiting = recipe.reduce((a, b) => before[a.ingredientId] / a.quantity <= before[b.ingredientId] / b.quantity ? a : b);
    return { id: menu.id, name: menu.name, standalone, plates, lines, limiting: ingredients.get(limiting.ingredientId)!.name };
  });
  return { asOf: data.asOf, horizonDays: data.horizonDays, stock, shortages, surplus, expiring, usableBatches: validBatches, excludedBatches, warnings, completeDemand, menuPlan, remaining };
}

export type Analysis = ReturnType<typeof analyzeSnapshot>;
