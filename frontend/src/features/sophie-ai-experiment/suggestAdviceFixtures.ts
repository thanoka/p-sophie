import type { SuggestAdviceInput } from "./suggestAdviceContract";

/** Synthetic, fresh per call; never contains real supplier/customer data. */
export function createSuggestAdviceFixture(): SuggestAdviceInput {
  return {
    analysisId: "fixture-analysis-1", generatedAt: "2026-11-23T09:00:00+07:00", dataSource: "fixture",
    forecast: {
      run: { runId: "fixture-v4-1", modelVersion: "fixture-only", targetTransform: "log1p", forecastMethod: "recursive", sourceType: "demo", status: "historical_synthetic_demo", dataAsOfDate: "2026-11-22", lastObservedWeek: "2026-11-16", firstForecastWeek: "2026-11-23", forecastEndDate: "2026-11-29", horizonWeeks: 1, fixtureLabel: "historical-synthetic-demo", sourceFile: "forecast_future_weekly.csv" },
      forecasts: [
        { menuSkuId: "SKU-M-STEAK", workspaceMenuId: null, weekStart: "2026-11-23", weekEnd: "2026-11-29", horizonWeek: 1, forecastQuantity: 100, unit: "units" },
        { menuSkuId: "SKU-M-BURGER", workspaceMenuId: null, weekStart: "2026-11-23", weekEnd: "2026-11-29", horizonWeek: 1, forecastQuantity: 50, unit: "units" },
      ],
    },
    menus: [{ menuSkuId: "SKU-M-STEAK", name: "Fixture Steak" }, { menuSkuId: "SKU-M-BURGER", name: "Fixture Burger" }],
    completeBomMenuSkuIds: ["SKU-M-STEAK", "SKU-M-BURGER"],
    bom: [
      { menuSkuId: "SKU-M-STEAK", ingredientSkuId: "BEEF", quantity: 0.2, unit: "kg", unitCost: null, extendedCost: null },
      { menuSkuId: "SKU-M-BURGER", ingredientSkuId: "BEEF", quantity: 0.1, unit: "kg", unitCost: null, extendedCost: null },
      { menuSkuId: "SKU-M-STEAK", ingredientSkuId: "POTATO", quantity: 0.1, unit: "kg", unitCost: null, extendedCost: null },
      { menuSkuId: "SKU-M-BURGER", ingredientSkuId: "POTATO", quantity: 0.2, unit: "kg", unitCost: null, extendedCost: null },
    ],
    masters: [
      { ingredientSkuId: "BEEF", name: "Fixture Beef", baseUnit: "kg", leadDays: 2, safetyDays: 1, minimumPurchaseUnits: 4 },
      { ingredientSkuId: "POTATO", name: "Fixture Potato", baseUnit: "kg", leadDays: 1, safetyDays: 1, minimumPurchaseUnits: 1 },
    ],
    inventory: { snapshotId: "fixture-snapshot-1", sourceType: "demo", asOfDate: "2026-11-22", status: "ready", missingSkuIds: [], items: [
      { date: "2026-11-22", ingredientSkuId: "BEEF", closingStock: 10, baseUnit: "kg" },
      { date: "2026-11-22", ingredientSkuId: "POTATO", closingStock: 30, baseUnit: "kg" },
    ] },
    packSizesBase: { BEEF: 5, POTATO: 2 },
    pendingPurchaseOrders: { BEEF: { status: "known", quantityBase: 0, availableBy: null }, POTATO: { status: "known", quantityBase: 0, availableBy: null } },
  };
}
