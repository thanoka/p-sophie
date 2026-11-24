import assert from "node:assert/strict";
import fixture from "../../../data/demo.json";
import { analyzeSnapshot } from "./adviceEngine";
import type { SaleLine } from "../../../lib/pos";
import { buildWorkspaceSnapshot, forecastWindow, selectWorkspaceForecast, type WorkspaceInput } from "./sharedSnapshot";

const original = JSON.stringify(fixture);
const seven = buildWorkspaceSnapshot(fixture, 7);
assert.equal(seven.forecast.reduce((sum, item) => sum + item.plates, 0), 487, "same 7-day total as Forecast page");
assert.deepEqual(forecastWindow(7), { from: "2026-07-01", to: "2026-07-07" });
const a = analyzeSnapshot(seven);
const salmon = a.stock.find(item => item.id === "salmon")!;
assert.equal(salmon.available, 14.7, "aggregate both original Inventory batches, not just the 6.5 kg lot");
assert.equal(salmon.demand, 11.28);
assert.equal(salmon.need, 11.28, "procurement covers entire selected horizon, not only lead time");
assert.equal(salmon.shortage, 0);
const beef = a.stock.find(item => item.id === "beef")!;
assert.equal(beef.demand, 21.03, "shared beef demand combines burgers and pasta");
assert.equal(beef.shortage, 15.83);
assert.equal(beef.orderQuantity, 16);
assert.equal(a.stock.find(item => item.id === "potato")!.orderQuantity, 10, "preserve original minimumOrder in base units");
assert.ok(a.surplus.every(item => item.demand > 0), "unmodelled ingredients cannot be called surplus just because forecast use is zero");

const fourteen = buildWorkspaceSnapshot(fixture, 14);
assert.equal(fourteen.forecast.reduce((sum, item) => sum + item.plates, 0), 998);
assert.deepEqual(forecastWindow(14), { from: "2026-07-01", to: "2026-07-14" });
const b = analyzeSnapshot(fourteen).stock.find(item => item.id === "salmon")!;
assert.equal(b.needDays, 14);
assert.equal(b.need, 23.28);
assert.equal(b.shortage, 8.58);
assert.equal(b.orderQuantity, 9);

const changed: WorkspaceInput = JSON.parse(original);
changed.batches.find(item => item.id === "SF-0627")!.quantity += 2;
const c = analyzeSnapshot(buildWorkspaceSnapshot(changed, 14)).stock.find(item => item.id === "salmon")!;
assert.equal(c.available, 16.7, "adapter reads edited in-memory inventory, not static stock fixtures");
assert.equal(c.shortage, 6.58);
changed.menu.find(item => item.id === "salmon-plate")!.recipe[0].quantity = 0.3;
assert.equal(analyzeSnapshot(buildWorkspaceSnapshot(changed, 7)).stock.find(item => item.id === "salmon")!.demand, 14.1, "BOM edits update shared analysis");
changed.orders = [{ status: "Approved" }];
assert.equal(buildWorkspaceSnapshot(changed, 7).notes!.length, 1, "unreceived orders are flagged, not silently subtracted without receipt dates");
changed.menu = changed.menu.filter(item => item.id !== "salmon-plate");
const incomplete = analyzeSnapshot(buildWorkspaceSnapshot(changed, 7));
assert.equal(incomplete.completeDemand, false);
assert.ok(incomplete.stock.every(item => item.orderQuantity === 0), "missing menu mapping must block partial purchasing advice");
assert.equal(JSON.stringify(fixture), original, "all adapters/analysis are read-only");

const sale: SaleLine = {
  id: "POS-1", soldAt: "2026-07-10T12:00", menuId: "salmon-plate", channel: "Dine-in",
  quantity: 30, unitPrice: 10, discount: 0, promotionId: "", status: "paid",
};
assert.equal(selectWorkspaceForecast([{ ...sale, status: "void" }]).kind, "sample", "non-posted lines keep the sample forecast");
const salesWorkspace = { ...fixture, sales: [sale] };
const savedSales = JSON.stringify(salesWorkspace.sales);
const pos = selectWorkspaceForecast(salesWorkspace.sales);
assert.equal(pos.kind, "pos");
assert.deepEqual(forecastWindow(7, pos), { from: "2026-07-11", to: "2026-07-17" });
assert.deepEqual(forecastWindow(14, pos), { from: "2026-07-11", to: "2026-07-24" });
const posSnapshot = buildWorkspaceSnapshot(salesWorkspace, 14, pos);
assert.deepEqual(posSnapshot.forecast, [{ menuId: "salmon-plate", plates: 420 }], "analysis uses the same 14-day POS projection as Forecast");
const partialPos = analyzeSnapshot(posSnapshot);
assert.equal(partialPos.stock.find(item => item.id === "salmon")!.available, 14.7, "POS leaves shared inventory at its original snapshot date");
assert.equal(partialPos.stock.find(item => item.id === "salmon")!.demand, 100.8, "POS units use the shared saved BOM");
assert.equal(partialPos.completeDemand, false, "missing POS menu coverage cannot produce workspace-wide advice");
assert.ok(partialPos.stock.every(item => item.orderQuantity === 0));
assert.ok(partialPos.menuPlan.every(item => item.plates === 0));
const allMenuSales = fixture.menu.map((item, i) => ({ ...sale, id: `POS-${i}`, menuId: item.id }));
const completePos = analyzeSnapshot(buildWorkspaceSnapshot({ ...fixture, sales: allMenuSales }, 7));
assert.equal(completePos.completeDemand, true);
assert.ok(completePos.stock.some(item => item.orderQuantity > 0));
assert.equal(JSON.stringify(salesWorkspace.sales), savedSales);
assert.equal(JSON.stringify(fixture), original);
console.log("PASS: original fixtures, 487/998 Forecast totals, stock aggregation, 7/14-day demand, shared ingredients, MOQ, edited stock/BOM, incomplete mappings, input immutability");
console.log("PASS: POS fallback, shared horizon and projection, stock/BOM, and incomplete POS coverage");
