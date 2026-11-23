import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareSupabaseForecastData } from "./supabaseForecastPreparation";
const input: Parameters<typeof prepareSupabaseForecastData>[0] = {
  scope: { asOfDate: "2026-11-22", today: "2026-11-23", mode: "historical_simulation" }, historyStart: "2026-11-16",
  menus: [{ menuSkuId: "SKU-M-A", name: "Test" }], sales: [{ date: "2026-11-16", menuSkuId: "SKU-M-A", quantity: 5, promotionId: null }],
  bom: [{ menuSkuId: "SKU-M-A", ingredientSkuId: "I1", quantity: 0.2, unit: "kg", unitCost: null, extendedCost: null }],
  skuMaster: [{ ingredientSkuId: "I1", name: "Ingredient", baseUnit: "kg", leadDays: 2, safetyDays: 1, minimumPurchaseUnits: 1 }],
  inventory: { asOfDate: "2026-11-22", status: "ready", missingSkuIds: [], items: [{ date: "2026-11-22", ingredientSkuId: "I1", closingStock: 10, baseUnit: "kg" }] },
  promotions: [], festivals: [], coverage: { through: "2026-11-22", complete: true, posSemantics: "verified-completed-net-quantity" },
};
test("normalized sources feed existing V4 history contract, without fabricating inference", () => {
  const result = prepareSupabaseForecastData(input);
  assert.equal(result.validation.sourcesReady, true); assert.equal(result.validation.inferenceReady, false);
  assert.equal(result.sourceType, "demo"); assert.equal(result.mode, "historical_simulation");
  assert.equal(result.modelInputDraft.historyWeekly[0].target_qty, 5);
  assert.equal(result.advice?.[0].pendingPurchaseOrderStatus, "unknown");
});
test("missing context, POS semantics, coverage and weeks block readiness", () => {
  const result = prepareSupabaseForecastData({ ...input, sales: [], promotions: null, festivals: null, coverage: { through: "2026-11-20", complete: false, posSemantics: "unknown" } });
  assert.equal(result.validation.sourcesReady, false); assert.equal(result.missingWeeks.length, 1); assert.equal(result.validation.blockers.length, 5);
});
test("mismatched as-of snapshot is blocked; no advice generated", () => {
  const result = prepareSupabaseForecastData({ ...input, inventory: { ...input.inventory, asOfDate: "2026-11-21" } });
  assert.equal(result.validation.sourcesReady, false); assert.equal(result.advice, null);
});
test("unknown BOM menus and out-of-window sales cannot enter preparation", () => {
  assert.throws(() => prepareSupabaseForecastData({ ...input, bom: [{ ...input.bom[0], menuSkuId: "SKU-M-OTHER" }] }), /unknown menu/);
  assert.throws(() => prepareSupabaseForecastData({ ...input, sales: [{ ...input.sales[0], date: "2026-11-15" }] }), /precede/);
});
