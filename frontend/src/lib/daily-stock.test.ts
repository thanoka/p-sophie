import assert from "node:assert/strict";
import { buildDailyStock, stockStartDate } from "./daily-stock";
import { addDays, demo } from "./demo";
import type { SaleLine } from "./pos";

const day = addDays(stockStartDate, 1);
const tomorrow = addDays(day, 1);
const sale: SaleLine = {
  id: "SALE", soldAt: `${day}T12:00:00`, menuId: "rib-eye", channel: "Dine-in", quantity: 10,
  unitPrice: 40, discount: 0, promotionId: "", status: "paid",
};
const undated = { ...demo.batches.find(batch => batch.id === "RE-0624")!, quantity: 7.4 };
const received = { id: "RC-NEW", ingredientId: "ribeye", quantity: 4, receivedQuantity: 5, receivedOn: day, expiry: tomorrow };
const legacy = { id: "RC-OLD", ingredientId: "ribeye", quantity: 3, receivedOn: day, expiry: tomorrow };
const waste = (id: string, batchId: string, quantity: number) => ({
  id, ingredientId: "ribeye", batchId, quantity, cost: 0, reason: "Other", note: "", date: day,
});
const state: Parameters<typeof buildDailyStock>[0] = {
  ingredients: demo.ingredients,
  menu: demo.menu,
  batches: [...demo.batches.map(batch => batch.id === undated.id ? undated : batch), received, legacy],
  waste: [...demo.waste, waste("W-1", undated.id, 1), waste("W-2", received.id, 1), waste("W-3", legacy.id, 2)],
  sales: [
    sale,
    { ...sale, id: "REFUND", status: "refunded" },
    { ...sale, id: "VOID", status: "void" },
    { ...sale, id: "CANCELLED", status: "cancelled" },
    { ...sale, id: "HISTORIC", soldAt: `${addDays(stockStartDate, -1)}T12:00:00` },
  ],
  stockCloses: [],
};
const originalState = JSON.stringify(state);
const ribeye = (report: ReturnType<typeof buildDailyStock>) => report.rows.find(row => row.ingredientId === "ribeye")!;

const first = buildDailyStock(state, stockStartDate);
assert.equal(ribeye(first).closing, 21.6);
assert.equal(first.rows.find(row => row.ingredientId === "salmon")?.closing, 14.7, "sample waste before the baseline is already reflected");
const daily = buildDailyStock(state, day);
assert.deepEqual(ribeye(daily), { ingredientId: "ribeye", unit: "kg", opening: 21.6, stockIn: 10, usage: 3.2, waste: 4, closing: 24.4 });
assert.equal(daily.rows.find(row => row.ingredientId === "butter")?.usage, 0.3);
assert.equal(daily.isSaved, false);

const closed = { ...state, stockCloses: [{ date: day, rows: daily.rows }] };
assert.equal(buildDailyStock(closed, day).isSaved, true);
const next = buildDailyStock(closed, tomorrow);
assert.equal(next.carriedClose, true);
assert.equal(ribeye(next).opening, 24.4);
assert.equal(ribeye(buildDailyStock(closed, addDays(tomorrow, 10))).opening, 24.4, "days without activity carry the balance");

const late = { ...closed, sales: [...closed.sales, { ...sale, id: "LATE", quantity: 100 }] };
assert.equal(buildDailyStock(late, day).needsUpdate, true);
assert.equal(buildDailyStock(late, tomorrow).carriedClose, false);
assert.equal(ribeye(buildDailyStock(late, tomorrow)).opening, -7.6, "late sales revise the next opening and show shortages");
const unknown = { ...closed, sales: [...closed.sales, { ...sale, id: "BAD", menuId: "missing-menu" }] };
assert.deepEqual(buildDailyStock(unknown, day).missingRecipes, ["missing-menu"]);
assert.equal(buildDailyStock(unknown, tomorrow).carriedClose, false);
assert.equal(JSON.stringify(state), originalState, "calculating the stock report does not change inventory or sales");
console.log("PASS: opening balances, received quantities, legacy lots, paid POS/BOM usage, waste, saved closes, and late changes.");
