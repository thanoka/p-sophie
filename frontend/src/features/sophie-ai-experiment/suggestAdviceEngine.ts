import { validateForecastInventoryAsOf } from "./forecastV4Contract";
import { validateForecastRow } from "./forecastV4Adapter";
import { addDays, dateOnly, text } from "./supabaseDataAdapter";
import type { DataQualityWarning, IngredientAdvice, PendingPurchaseOrder, QualityCode, SuggestAdviceInput, SuggestAdviceResult } from "./suggestAdviceContract";

const validNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;
function nonnegative(n: unknown, field: string): number { if (!validNumber(n)) throw new Error(`Invalid ${field}`); return n; }
function unique<T>(items: readonly T[], key: (item: T) => string, label: string): Map<string, T> {
  const result = new Map<string, T>();
  for (const item of items) { const id = text(key(item)); if (result.has(id)) throw new Error(`Duplicate ${label}: ${id}`); result.set(id, item); }
  return result;
}
function day(value: string) { if (dateOnly(value) !== value) throw new Error("Expected calendar date"); return value; }

/** Pure calculation. No SDK, UI, network, storage, orders or training side effects. */
export function analyzeForecastV4(input: SuggestAdviceInput): SuggestAdviceResult {
  text(input.analysisId); text(input.inventory.snapshotId); text(input.forecast.run.runId); text(input.forecast.run.modelVersion);
  if (!Number.isFinite(Date.parse(input.generatedAt)) || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(input.generatedAt)) throw new Error("generatedAt requires offset-aware timestamp");
  const { forecast, inventory } = input, { run } = forecast;
  day(run.dataAsOfDate); day(run.firstForecastWeek); day(run.forecastEndDate); day(run.lastObservedWeek);
  if (!Number.isInteger(run.horizonWeeks) || run.horizonWeeks < 1 || run.horizonWeeks > 8 ||
    new Date(run.firstForecastWeek).getUTCDay() !== 1 || run.firstForecastWeek !== addDays(run.dataAsOfDate, 1) ||
    run.lastObservedWeek !== addDays(run.dataAsOfDate, -6) || run.forecastEndDate !== addDays(run.firstForecastWeek, run.horizonWeeks * 7 - 1) ||
    run.targetTransform !== "log1p" || run.forecastMethod !== "recursive" ||
    !["model", "demo"].includes(run.sourceType) || run.status === "invalid" ||
    (run.sourceType === "model" && run.status !== "ready") || (run.sourceType === "demo" && run.status !== "historical_synthetic_demo")) throw new Error("Invalid forecast metadata");
  const menus = unique(input.menus, row => row.menuSkuId, "menu");
  if (!menus.size) throw new Error("Complete menu scope is required");
  const masters = unique(input.masters, row => row.ingredientSkuId, "master");
  const stocks = unique(inventory.items, row => row.ingredientSkuId, "inventory SKU");
  const completeBom = new Set(input.completeBomMenuSkuIds);
  if (completeBom.size !== input.completeBomMenuSkuIds.length || [...completeBom].some(id => !menus.has(id))) throw new Error("Invalid BOM completeness catalog");
  const warnings: DataQualityWarning[] = [];
  const warn = (code: QualityCode, message: string, ingredientSkuId: string | null = null, menuSkuId: string | null = null, severity: "warning" | "blocking" = "blocking") => warnings.push({ code, message, ingredientSkuId, menuSkuId, severity });
  const result: SuggestAdviceResult = {
    schemaVersion: "1.0.0", algorithmVersion: "v4-bom-horizon-1", analysisId: input.analysisId, generatedAt: input.generatedAt,
    forecastRunId: run.runId, modelVersion: run.modelVersion, forecastStatus: run.status, sourceType: run.sourceType, dataSource: input.dataSource,
    inventorySnapshotId: inventory.snapshotId, asOfDate: run.dataAsOfDate, periodStart: run.firstForecastWeek, periodEnd: run.forecastEndDate,
    menuScope: [...menus.keys()].sort(), status: "blocked", completeDemand: false, ingredients: [], warnings,
    assumptions: ["Quantities are arithmetic conditional on the supplied forecast and complete declared menu scope, not guaranteed future demand.", "Closing-stock snapshot only; future expiry, waste, receipts and daily stockout timing are not simulated.", "Surplus means on-hand remainder after full forecast demand; it does not establish capacity for any other menu.", "Reorder is a full-horizon top-up in verified purchase packs; no purchase order is created."],
  };
  day(inventory.asOfDate);
  if (inventory.asOfDate !== run.dataAsOfDate || inventory.items.some(row => row.date !== inventory.asOfDate)) {
    warn("AS_OF_MISMATCH", "Forecast and every inventory row must share the exact as-of date"); return result;
  }
  if (inventory.sourceType !== run.sourceType) { warn("SOURCE_MISMATCH", "Demo and model inventory sources cannot be mixed"); return result; }
  validateForecastInventoryAsOf(forecast, inventory);
  if (inventory.status !== "ready" || inventory.missingSkuIds.length) { warn("INVENTORY_NOT_READY", "Inventory snapshot is missing/stale/incomplete"); return result; }
  for (const stock of stocks.values()) { nonnegative(stock.closingStock, "closing stock"); text(stock.baseUnit); }
  const totals = new Map<string, number>(), seenForecast = new Set<string>();
  for (const point of forecast.forecasts) {
    validateForecastRow(point);
    if (!menus.has(point.menuSkuId) || point.unit !== "units" || point.horizonWeek > run.horizonWeeks || point.weekStart !== addDays(run.firstForecastWeek, (point.horizonWeek - 1) * 7)) throw new Error("Forecast outside declared menu/week/unit scope");
    const key = `${point.menuSkuId}:${point.horizonWeek}`;
    if (seenForecast.has(key)) throw new Error("Duplicate forecast SKU/week"); seenForecast.add(key);
    totals.set(point.menuSkuId, nonnegative((totals.get(point.menuSkuId) ?? 0) + point.forecastQuantity, "forecast total"));
  }
  let completeDemand = true;
  for (const id of menus.keys()) for (let week = 1; week <= run.horizonWeeks; week++) if (!seenForecast.has(`${id}:${week}`)) {
    completeDemand = false; warn("INCOMPLETE_FORECAST", `Missing forecast week ${week}`, null, id);
  }
  const recipes = new Map<string, typeof input.bom[number][]>();
  const seenBom = new Set<string>();
  for (const line of input.bom) {
    if (!menus.has(line.menuSkuId)) throw new Error("BOM menu outside declared scope");
    text(line.ingredientSkuId); text(line.unit); nonnegative(line.quantity, "BOM quantity");
    if (!line.quantity) throw new Error("BOM quantity must be positive");
    const key = `${line.menuSkuId}:${line.ingredientSkuId}`;
    if (seenBom.has(key)) throw new Error("Duplicate BOM menu/ingredient; verify recipe grain before combining"); seenBom.add(key);
    recipes.set(line.menuSkuId, [...(recipes.get(line.menuSkuId) ?? []), line]);
  }
  const contributions = new Map<string, IngredientAdvice["demand"]["contributions"]>();
  const invalidIngredients = new Set<string>();
  for (const id of menus.keys()) {
    const recipe = recipes.get(id);
    if (!completeBom.has(id) || !recipe?.length) { completeDemand = false; warn("MISSING_BOM", "Recipe completeness not verified", null, id); }
    for (const line of recipe ?? []) {
      const master = masters.get(line.ingredientSkuId), stock = stocks.get(line.ingredientSkuId);
      if (!master) { completeDemand = false; invalidIngredients.add(line.ingredientSkuId); warn("MISSING_MASTER", "Ingredient master not available", line.ingredientSkuId, id); }
      if (master && (master.baseUnit !== line.unit || (stock && stock.baseUnit !== line.unit))) {
        completeDemand = false; invalidIngredients.add(line.ingredientSkuId); warn("UNIT_MISMATCH", "BOM/master/snapshot units differ; conversion is not inferred", line.ingredientSkuId, id);
      }
      const forecastQuantity = totals.get(id) ?? 0;
      const ingredientQuantity = nonnegative(forecastQuantity * line.quantity, "ingredient demand");
      contributions.set(line.ingredientSkuId, [...(contributions.get(line.ingredientSkuId) ?? []), { menuSkuId: id, forecastQuantity, bomQuantity: line.quantity, ingredientQuantity, unit: line.unit }]);
    }
  }
  result.completeDemand = completeDemand;
  const demandBlockers = [...new Set(warnings.map(w => w.code))];
  const ids = [...new Set([...contributions.keys(), ...stocks.keys()])].sort();
  for (const id of ids) {
    const stock = stocks.get(id), master = masters.get(id);
    if (!stock) warn("MISSING_STOCK", "No exact as-of stock for ingredient", id);
    const parts = contributions.get(id) ?? [];
    const demand = invalidIngredients.has(id) ? null : nonnegative(parts.reduce((sum, row) => sum + row.ingredientQuantity, 0), "total ingredient demand");
    const comparable = !!stock && !!master && stock.baseUnit === master.baseUnit && demand !== null;
    const demandStatus = demand === null ? "unavailable" as const : completeDemand ? "exact" as const : "lower_bound" as const;
    const shortage = comparable ? Math.max(0, demand! - stock.closingStock) : null;
    const surplus = comparable && completeDemand ? Math.max(0, stock.closingStock - demand!) : null;
    const pending: PendingPurchaseOrder = input.pendingPurchaseOrders[id] ?? { status: "unknown", quantityBase: null };
    if (!["known", "unknown"].includes(pending.status) || (pending.status === "unknown" && pending.quantityBase !== null)) throw new Error("Invalid pending PO state");
    const blockers: QualityCode[] = [];
    const block = (code: QualityCode, message: string) => { if (!blockers.includes(code)) blockers.push(code); warn(code, message, id); };
    if (!completeDemand) blockers.push(...demandBlockers); // Global demand may omit shared ingredients.
    if (!comparable) blockers.push(!stock ? "MISSING_STOCK" : !master ? "MISSING_MASTER" : "UNIT_MISMATCH");
    let incoming: number | null = null;
    if (pending.status === "unknown") block("UNKNOWN_PO", "Outstanding PO quantity is unknown; reorder cannot be finalized");
    else {
      nonnegative(pending.quantityBase, "pending PO quantity");
      if (pending.quantityBase === 0) incoming = 0;
      else if (!pending.availableBy || day(pending.availableBy) <= inventory.asOfDate || pending.availableBy > run.firstForecastWeek) block("PO_TIMING", "Positive pending PO must have verified availability by forecast start, after as-of");
      else incoming = pending.quantityBase;
    }
    const lead = master?.leadDays ?? null, safety = master?.safetyDays ?? null, moq = master?.minimumPurchaseUnits ?? null;
    const policyValid = [lead, safety, moq].every(value => validNumber(value) && Number.isInteger(value));
    if (!policyValid) block("INVALID_POLICY", "Lead days, safety days and MOQ must be verified nonnegative integers");
    if (policyValid && lead! + safety! > run.horizonWeeks * 7) block("INSUFFICIENT_HORIZON", "Forecast does not cover lead time plus safety days");
    const pack = input.packSizesBase[id] ?? null;
    if (!validNumber(pack) || pack <= 0) block("MISSING_PACK_SIZE", "Verified base quantity per purchase unit is required");
    const netShortage = comparable && completeDemand && incoming !== null ? Math.max(0, demand! - stock.closingStock - incoming) : null;
    let purchaseUnits: number | null = null, quantityBase: number | null = null;
    if (!blockers.length && netShortage !== null) {
      purchaseUnits = netShortage === 0 ? 0 : Math.max(moq!, Math.ceil(netShortage / pack!));
      nonnegative(purchaseUnits, "purchase units");
      quantityBase = nonnegative(purchaseUnits * pack!, "reorder quantity");
    }
    result.ingredients.push({ ingredientSkuId: id, ingredientName: master?.name ?? null, baseUnit: master?.baseUnit ?? stock?.baseUnit ?? null, availableStock: stock?.closingStock ?? null,
      demand: { quantity: demand, status: demandStatus, contributions: parts.sort((a, b) => a.menuSkuId.localeCompare(b.menuSkuId)) },
      shortage: { quantity: shortage, status: shortage === null ? "unavailable" : demandStatus, basis: "on_hand_only" },
      surplus: { quantity: surplus, status: surplus === null ? "unavailable" : "exact", basis: "on_hand_minus_full_horizon_demand" }, pendingPurchaseOrder: { ...pending },
      reorder: { status: blockers.length ? "needs_data" : "calculated", quantityBase, purchaseUnits, packSizeBase: validNumber(pack) && pack > 0 ? pack : null, minimumPurchaseUnits: validNumber(moq) ? moq : null, leadDays: validNumber(lead) ? lead : null, safetyDays: validNumber(safety) ? safety : null, netShortage, blockers: [...new Set(blockers)], basis: "full_forecast_horizon_top_up", timingStatus: "not_assessed_weekly_forecast" },
    });
  }
  warn("SNAPSHOT_LIMITATION", "Expiry, future waste and daily delivery/stockout timing require additional data", null, null, "warning");
  result.status = completeDemand && result.ingredients.every(row => row.reorder.status === "calculated") ? "calculated" : "partial";
  return result;
}
