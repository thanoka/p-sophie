import assert from "node:assert/strict";
import { test } from "node:test";
import { numeric, dateOnly, validateScope, mapColumns, knownMappings, bomRecord, inventoryRecord, inventorySnapshot, skuMasterRecord, normalizeUnit, weeklySales, prepareV4History, contextFeatures, prepareAdvice, calendarEvent, saleRecord, weeklySummaryRecord, type DataScope } from "./supabaseDataAdapter";
const scope: DataScope = { asOfDate: "2026-11-22", today: "2026-11-23", mode: "live" };
const menu = [{ menuSkuId: "SKU-M-A", name: "Test menu" }];
const stock = { date: scope.asOfDate, ingredientSkuId: "I1", closingStock: 12, baseUnit: "kg" };
const bom = bomRecord({ menuSkuId: "SKU-M-A", ingredientSkuId: "I1", quantity: "0.2", unit: "kg", unitCost: 10, extendedCost: 2 });
test("numeric parser preserves missing, zero, grouped decimals and rejects corruption", () => {
  assert.equal(numeric("21,601.88"), 21601.88); assert.equal(numeric(0), 0);
  for (const input of [null, undefined, "", "  "]) assert.equal(numeric(input), null);
  for (const input of ["1,00", "NaN", Infinity, "0x10", "1e999", "1 000", {}, true]) assert.throws(() => numeric(input));
  assert.equal(weeklySummaryRecord({ weekStart: "2026-11-16", netUsd: "" }).netUsd, null);
  assert.throws(() => saleRecord({ soldAt: "2026-11-16", menuSkuId: "SKU-M-A", quantity: "", promotionId: null }));
});
test("calendar validation, leap years, PostgreSQL timestamps, Bangkok boundaries", () => {
  assert.equal(dateOnly("2024-02-29"), "2024-02-29");
  for (const input of ["2025-02-29", "2026-04-31", "2026-13-01", "11/22/2026", "2026-11-22T25:00:00Z", new Date(NaN)]) assert.throws(() => dateOnly(input));
  assert.equal(dateOnly("2026-11-22T18:00:00Z"), "2026-11-23");
  assert.equal(dateOnly("2026-11-22 23:10:00.123456"), "2026-11-22");
  assert.equal(dateOnly("2026-11-22 23:10:00+00"), "2026-11-23");
  assert.equal(dateOnly(new Date("2026-11-22T18:00:00Z")), "2026-11-23");
});
test("future live as-of rejected; simulation explicitly permitted", () => {
  assert.throws(() => validateScope({ ...scope, asOfDate: "2027-12-26" }));
  validateScope({ ...scope, asOfDate: "2027-12-26", mode: "historical_simulation" });
});
test("exact bracket mapping preserves special names and rejects aliases", () => {
  const row = { Menu_SKU_ID: "SKU-M-A", Ingredient_SKU_ID: "I1", Quantity: "0.2", UOM: "kg", "Unit_Cost ($)": "10", "Extended_Cost ($)": "2" };
  assert.deepEqual(bomRecord(mapColumns(row, knownMappings.BOM, Object.keys(row))), bom);
  assert.throws(() => mapColumns({ quantity: 1 }, { quantity: "Quantity" }, ["Quantity"]));
  assert.throws(() => bomRecord({ ...bom, quantity: "NaN" }));
});
test("inventory uses exact as-of, no cross-day sums; missing and stale explicit", () => {
  const old = { ...stock, date: "2026-11-21", closingStock: 99 };
  assert.equal(inventorySnapshot([old, stock], scope, ["I1"]).items[0].closingStock, 12);
  assert.equal(inventorySnapshot([old], scope, ["I1"]).status, "stale");
  assert.equal(inventorySnapshot([], scope, ["I1"]).status, "missing");
  assert.equal(inventorySnapshot([stock], scope, ["I1", "I2"]).status, "missing");
  assert.throws(() => inventorySnapshot([stock, stock], scope, ["I1"]), /Duplicate/);
  assert.throws(() => inventorySnapshot([{ ...stock, date: "2026-11-23" }], scope, ["I1"]), /Future/);
  assert.throws(() => inventoryRecord({ date: "2026-11-22", ingredientSkuId: "I1", closingStock: null, baseUnit: "kg" }));
});
test("weekly aggregation: Monday boundary, incomplete weeks, missing weeks, mapping", () => {
  const sale = { date: "2026-11-16", menuSkuId: "SKU-M-A", quantity: 2, promotionId: null };
  assert.deepEqual(weeklySales([sale, { ...sale, date: "2026-11-22", quantity: 3 }], menu, scope), [{ week_start: "2026-11-16", sku_id: "SKU-M-A", target_qty: 5 }]);
  assert.equal(weeklySales([sale], menu, { ...scope, asOfDate: "2026-11-18" }).length, 0);
  assert.throws(() => weeklySales([{ ...sale, date: "2026-11-23" }], menu, scope), /Future/);
  assert.throws(() => weeklySales([{ ...sale, menuSkuId: "unknown" }], menu, scope), /mapping/);
  assert.throws(() => weeklySales([sale], [...menu, ...menu], scope), /duplicate/);
  assert.equal(prepareV4History([sale], menu, scope).sourceType, "model");
  assert.equal(prepareV4History([sale], menu, { ...scope, mode: "historical_simulation" }).sourceType, "demo");
  assert.throws(() => prepareV4History([sale], menu, { ...scope, asOfDate: "2026-11-21" }), /Sunday/);
});
test("promotion/festival context uses only known-on data, permits known future plans", () => {
  const event = calendarEvent({ id: "P1", startDate: "2026-11-23", endDate: "2026-11-29", knownOn: "2026-11-20", menuSkuId: null });
  assert.equal(contextFeatures([event], "2026-11-23", scope).length, 1);
  assert.equal(contextFeatures([{ ...event, knownOn: "2026-11-23" }], "2026-11-23", scope).length, 0);
  assert.throws(() => calendarEvent({ ...event, endDate: "2026-11-01" }));
});
test("advice requires matching stock/BOM units; pending POs remain unknown", () => {
  const master = { ingredientSkuId: "I1", name: "Ingredient", baseUnit: "kg", leadDays: 2, safetyDays: 1, minimumPurchaseUnits: 1 };
  const snapshot = inventorySnapshot([stock], scope, ["I1"]);
  const [result] = prepareAdvice([bom], [master], snapshot);
  assert.equal(result.availableStock, 12); assert.equal(result.pendingPurchaseOrderQuantity, null); assert.equal(result.pendingPurchaseOrderStatus, "unknown");
  assert.throws(() => prepareAdvice([{ ...bom, unit: "g" }], [master], snapshot), /Unit mismatch/);
  assert.throws(() => prepareAdvice([bom], [master, master], snapshot), /Duplicate/);
  assert.throws(() => prepareAdvice([bom], [master], { ...snapshot, status: "stale" }), /Stale/);
});

test("count-unit aliases normalize names only and leave unrelated units strict", () => {
  for (const unit of ["piece", "pcs.", "pcs", " PIECE ", " PCS. "]) assert.equal(normalizeUnit(unit), "pcs");
  for (const unit of ["kg", "g", "box", "pack", "each", "pieces", "pc", "KG"]) assert.equal(normalizeUnit(unit), unit);
  for (const unit of [null, undefined, "", " ", 12]) assert.throws(() => normalizeUnit(unit));
});

test("reported 11-SKU piece/pcs. mismatch normalizes to pcs without scaling stock or BOM", () => {
  // Synthetic identifiers/quantities: reproduces the owner's 2026-11-23 case.
  const dayScope = { ...scope, asOfDate: "2026-11-23", today: "2026-11-24" };
  const quantities = [0, 1, 2.5, 7, 11, 12, 31.25, 100, 250, 999, 21601.88];
  const rawStock = quantities.map((closingStock, index) => ({ date: dayScope.asOfDate, ingredientSkuId: `TEST-COUNT-${index + 1}`, closingStock, baseUnit: "piece", Multiplier_To_Base: 1000 }));
  const rawMasters = rawStock.map(row => ({ ingredientSkuId: row.ingredientSkuId, name: "Fixture count ingredient", baseUnit: "pcs.", leadDays: 1, safetyDays: 1, minimumPurchaseUnits: 1, Multiplier_To_Base: 12 }));
  const rawBOM = rawStock.map((row, index) => ({ menuSkuId: "SKU-M-COUNT", ingredientSkuId: row.ingredientSkuId, quantity: 0.25, unit: ["piece", "pcs.", "pcs"][index % 3], unitCost: 2, extendedCost: 0.5 }));
  const before = structuredClone({ rawStock, rawMasters, rawBOM });
  const stockRows = rawStock.map(inventoryRecord), masters = rawMasters.map(skuMasterRecord), recipes = rawBOM.map(bomRecord);
  const snapshot = inventorySnapshot(stockRows, dayScope, rawStock.map(row => row.ingredientSkuId));
  const advice = prepareAdvice(recipes, masters, snapshot);
  assert.equal(snapshot.status, "ready"); assert.equal(snapshot.items.length, 11); assert.equal(advice.length, 11);
  for (let index = 0; index < 11; index++) {
    assert.equal(snapshot.items[index].baseUnit, "pcs"); assert.equal(masters[index].baseUnit, "pcs"); assert.equal(recipes[index].unit, "pcs");
    assert.ok(Object.is(snapshot.items[index].closingStock, quantities[index]));
    assert.equal(advice[index].availableStock, quantities[index]); assert.equal(advice[index].bomQuantity, 0.25);
  }
  assert.deepEqual({ rawStock, rawMasters, rawBOM }, before);
});

test("count aliases never merge duplicate snapshots or permit physical unit mismatches", () => {
  const row = { ...stock, baseUnit: "piece" };
  assert.throws(() => inventorySnapshot([row, { ...row, baseUnit: "pcs." }], scope, [row.ingredientSkuId]), /Duplicate/);
  const master = skuMasterRecord({ ingredientSkuId: "I1", name: "Fixture", baseUnit: "pcs.", leadDays: 1, safetyDays: 1, minimumPurchaseUnits: 1 });
  const recipe = bomRecord({ ...bom, unit: "pcs" });
  assert.throws(() => prepareAdvice([recipe], [master], inventorySnapshot([stock], scope, ["I1"])), /Unit mismatch/);
  assert.equal(inventorySnapshot([row], scope, ["I1"]).items[0].closingStock, row.closingStock);
});
