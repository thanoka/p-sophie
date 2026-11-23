import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeForecastV4 } from "./suggestAdviceEngine";
import { createSuggestAdviceFixture } from "./suggestAdviceFixtures";
const ingredient = (result: ReturnType<typeof analyzeForecastV4>, id = "BEEF") => result.ingredients.find(row => row.ingredientSkuId === id)!;

test("shared ingredient demand, shortage, pack rounding and MOQ from real V4 shape", () => {
  const result = analyzeForecastV4(createSuggestAdviceFixture()), beef = ingredient(result);
  assert.equal(result.status, "calculated"); assert.equal(result.completeDemand, true);
  assert.equal(beef.demand.quantity, 25); assert.equal(beef.demand.contributions.length, 2);
  assert.equal(beef.shortage.quantity, 15); assert.equal(beef.shortage.status, "exact");
  assert.equal(beef.reorder.purchaseUnits, 4); assert.equal(beef.reorder.quantityBase, 20);
  assert.equal(beef.reorder.timingStatus, "not_assessed_weekly_forecast");
});
test("surplus reserves all menus' horizon demand and never asserts other-menu capacity", () => {
  const potato = ingredient(analyzeForecastV4(createSuggestAdviceFixture()), "POTATO");
  assert.equal(potato.demand.quantity, 20); assert.equal(potato.surplus.quantity, 10);
  assert.equal(potato.reorder.quantityBase, 0); assert.equal(potato.reorder.purchaseUnits, 0);
  assert.equal("menuPlan" in potato, false); assert.equal("capacity" in potato, false);
});
test("unknown or omitted PO preserves null; arithmetic shortage remains available", () => {
  for (const explicit of [false, true]) {
    const input = createSuggestAdviceFixture();
    if (explicit) input.pendingPurchaseOrders = { BEEF: { status: "unknown", quantityBase: null } }; else input.pendingPurchaseOrders = {};
    const result = analyzeForecastV4(input), beef = ingredient(result);
    assert.equal(result.status, "partial"); assert.equal(beef.shortage.quantity, 15);
    assert.equal(beef.pendingPurchaseOrder.status, "unknown"); assert.equal(beef.pendingPurchaseOrder.quantityBase, null);
    assert.equal(beef.reorder.quantityBase, null); assert.equal(beef.reorder.netShortage, null);
    assert.ok(beef.reorder.blockers.includes("UNKNOWN_PO"));
  }
});
test("known PO is deducted once only when available before forecast demand starts", () => {
  const input = createSuggestAdviceFixture(); input.pendingPurchaseOrders = { ...input.pendingPurchaseOrders, BEEF: { status: "known", quantityBase: 10, availableBy: "2026-11-23" } };
  const beef = ingredient(analyzeForecastV4(input));
  assert.equal(beef.shortage.quantity, 15); assert.equal(beef.reorder.netShortage, 5); assert.equal(beef.reorder.quantityBase, 20);
  input.pendingPurchaseOrders = { BEEF: { status: "known", quantityBase: 10, availableBy: "2026-11-24" } };
  assert.ok(ingredient(analyzeForecastV4(input)).reorder.blockers.includes("PO_TIMING"));
});
test("missing/unattested BOM makes demand a lower bound and suppresses every surplus", () => {
  for (const omitLines of [true, false]) {
    const input = createSuggestAdviceFixture();
    if (omitLines) input.bom = input.bom.filter(row => row.menuSkuId !== "SKU-M-BURGER");
    else input.completeBomMenuSkuIds = ["SKU-M-STEAK"];
    const result = analyzeForecastV4(input);
    assert.equal(result.completeDemand, false); assert.ok(result.warnings.some(w => w.code === "MISSING_BOM"));
    for (const row of result.ingredients) { assert.equal(row.demand.status, "lower_bound"); assert.equal(row.surplus.quantity, null); assert.equal(row.reorder.quantityBase, null); }
  }
});
test("unit mismatch blocks affected ingredient and all surplus claims", () => {
  const input = createSuggestAdviceFixture(); input.bom = input.bom.map((row, i) => i === 0 ? { ...row, unit: "g" } : row);
  const result = analyzeForecastV4(input), beef = ingredient(result);
  assert.equal(beef.demand.status, "unavailable"); assert.equal(beef.demand.quantity, null); assert.equal(beef.shortage.quantity, null);
  assert.equal(ingredient(result, "POTATO").surplus.quantity, null);
  assert.ok(result.warnings.some(w => w.code === "UNIT_MISMATCH"));
});
test("as-of and row-date mismatch return blocked reports with no calculations", () => {
  for (const header of [true, false]) {
    const input = createSuggestAdviceFixture();
    if (header) input.inventory.asOfDate = "2026-11-21"; else input.inventory.items[0].date = "2026-11-21";
    const result = analyzeForecastV4(input); assert.equal(result.status, "blocked"); assert.equal(result.ingredients.length, 0); assert.equal(result.warnings[0].code, "AS_OF_MISMATCH");
  }
});
test("demo/model sources cannot be mixed; stale and missing snapshots block", () => {
  const input = createSuggestAdviceFixture(); input.inventory.sourceType = "model";
  assert.equal(analyzeForecastV4(input).warnings[0].code, "SOURCE_MISMATCH");
  input.inventory.sourceType = "demo"; input.inventory.status = "stale";
  assert.equal(analyzeForecastV4(input).status, "blocked");
  input.inventory.status = "ready"; input.inventory.missingSkuIds = ["BEEF"];
  assert.equal(analyzeForecastV4(input).status, "blocked");
});
test("lead/safety/MOQ validation, unknown pack size and inadequate horizon", () => {
  for (const [field, value] of [["leadDays", -1], ["safetyDays", NaN], ["minimumPurchaseUnits", 1.5]] as const) {
    const input = createSuggestAdviceFixture(); input.masters = input.masters.map((row, i) => i === 0 ? { ...row, [field]: value } : row);
    assert.ok(ingredient(analyzeForecastV4(input)).reorder.blockers.includes("INVALID_POLICY"));
  }
  const input = createSuggestAdviceFixture(); input.packSizesBase = {};
  assert.ok(ingredient(analyzeForecastV4(input)).reorder.blockers.includes("MISSING_PACK_SIZE"));
  input.packSizesBase = { BEEF: 5 }; input.masters = input.masters.map(row => ({ ...row, leadDays: 8 }));
  assert.ok(ingredient(analyzeForecastV4(input)).reorder.blockers.includes("INSUFFICIENT_HORIZON"));
});
test("missing forecast weeks never become zero-demand or surplus", () => {
  const input = createSuggestAdviceFixture(); input.forecast.forecasts.pop();
  const result = analyzeForecastV4(input); assert.equal(result.completeDemand, false);
  assert.ok(result.warnings.some(w => w.code === "INCOMPLETE_FORECAST"));
  assert.ok(ingredient(result).reorder.blockers.includes("INCOMPLETE_FORECAST"));
  assert.equal(ingredient(result, "POTATO").surplus.quantity, null);
});
test("zero demand, decimal packs and overflow boundaries remain explicit", () => {
  const input = createSuggestAdviceFixture(); input.forecast.forecasts.forEach(row => { row.forecastQuantity = 0; });
  assert.equal(ingredient(analyzeForecastV4(input)).reorder.purchaseUnits, 0);
  input.forecast.forecasts[0].forecastQuantity = 100; input.packSizesBase = { BEEF: 0.5, POTATO: 2 };
  assert.equal(ingredient(analyzeForecastV4(input)).reorder.purchaseUnits, 20);
  input.packSizesBase = { BEEF: 1e-20 }; assert.throws(() => analyzeForecastV4(input), /purchase units/);
});
test("multiple complete weeks aggregate without double-counting stock", () => {
  const input = createSuggestAdviceFixture();
  input.forecast.run.horizonWeeks = 2; input.forecast.run.forecastEndDate = "2026-12-06";
  input.forecast.forecasts.push(...input.forecast.forecasts.map(row => ({ ...row, horizonWeek: 2 as const, weekStart: "2026-11-30", weekEnd: "2026-12-06" })));
  const beef = ingredient(analyzeForecastV4(input)); assert.equal(beef.demand.quantity, 50); assert.equal(beef.shortage.quantity, 40); assert.equal(beef.reorder.quantityBase, 40);
});
test("invalid forecast quantity, duplicate forecast/BOM/stock and unknown menu rejected", () => {
  const cases = [
    (x: ReturnType<typeof createSuggestAdviceFixture>) => { x.forecast.forecasts[0].forecastQuantity = NaN; },
    (x: ReturnType<typeof createSuggestAdviceFixture>) => { x.forecast.forecasts.push(x.forecast.forecasts[0]); },
    (x: ReturnType<typeof createSuggestAdviceFixture>) => { x.bom = [...x.bom, x.bom[0]]; },
    (x: ReturnType<typeof createSuggestAdviceFixture>) => { x.inventory.items.push(x.inventory.items[0]); },
    (x: ReturnType<typeof createSuggestAdviceFixture>) => { x.forecast.forecasts[0].menuSkuId = "SKU-M-OTHER"; },
  ];
  for (const mutate of cases) { const input = createSuggestAdviceFixture(); mutate(input); assert.throws(() => analyzeForecastV4(input)); }
});
test("missing stock/master is never treated as zero available stock", () => {
  const input = createSuggestAdviceFixture(); input.inventory.items = input.inventory.items.filter(row => row.ingredientSkuId !== "BEEF");
  let beef = ingredient(analyzeForecastV4(input)); assert.equal(beef.availableStock, null); assert.equal(beef.shortage.quantity, null);
  input.masters = input.masters.filter(row => row.ingredientSkuId !== "BEEF");
  beef = ingredient(analyzeForecastV4(input)); assert.equal(beef.demand.quantity, null); assert.equal(beef.reorder.status, "needs_data");
});
test("result serializes for history, retains provenance, and does not mutate inputs", () => {
  const input = createSuggestAdviceFixture(), before = structuredClone(input), result = analyzeForecastV4(input);
  assert.deepEqual(input, before); assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  assert.equal(result.forecastRunId, input.forecast.run.runId); assert.equal(result.inventorySnapshotId, input.inventory.snapshotId);
  assert.equal(result.schemaVersion, "1.0.0"); assert.deepEqual(analyzeForecastV4(input), result);
});
