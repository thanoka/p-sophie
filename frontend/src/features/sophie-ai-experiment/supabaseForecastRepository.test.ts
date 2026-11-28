import assert from "node:assert/strict";
import { test } from "node:test";
import { createSupabaseForecastRepository, type ReadClient, type ReadQuery, type VerifiedSchema } from "./supabaseForecastRepository";
import { knownMappings, type Row } from "./supabaseDataAdapter";
const scope = { asOfDate: "2026-11-22", today: "2026-11-23", mode: "live" as const };
// Mock schema only: line_id is NOT claimed to exist in production POS.
const schema: VerifiedSchema = { POS: { columns: [...Object.values(knownMappings.POS), "mock_line_id"], uniqueKey: ["mock_line_id"], dateStorage: "timestamptz" }, SKU: { columns: Object.values(knownMappings.SKU), uniqueKey: ["Date", "SKU_ID"], dateStorage: "iso-date-text" } };
function mock(rows: Row[], config: { denied?: boolean; cap?: number; changed?: boolean } = {}) {
  const calls: { table: string; select?: string; range?: number[]; filters: string[][] }[] = [];
  const client: ReadClient = { from(table) { const call = { table, filters: [] as string[][] } as typeof calls[number]; calls.push(call); return { select(columns) {
    call.select = columns; let start = 0, end = 0;
    const query: ReadQuery = {
      order() { return query; }, range(a, b) { start = a; end = b; call.range = [a, b]; return query; },
      eq(c, v) { call.filters.push([c, "eq", v]); return query; }, gte(c, v) { call.filters.push([c, "gte", v]); return query; },
      lte(c, v) { call.filters.push([c, "lte", v]); return query; }, lt(c, v) { call.filters.push([c, "lt", v]); return query; },
      then(resolve, reject) { return Promise.resolve(config.denied ? { data: null, error: { code: "42501" }, status: 403 } : { data: rows.slice(start, Math.min(end + 1, start + (config.cap ?? 1000))), error: null, status: 200, count: rows.length + (config.changed && calls.length > 1 ? 1 : 0) }).then(resolve, reject); },
    }; return query;
  } }; } };
  return { client, calls };
}
const rows = Array.from({ length: 5 }, (_, i) => ({ mock_line_id: i, Order_DateTime: "2026-11-16T10:00:00+07:00", Menu_SKU_ID: "SKU-M-A", Quantity: 2, Promotion_ID: null }));
test("pagination honors server cap below pageSize and preserves all rows", async () => {
  const m = mock(rows, { cap: 2 }); const repo = createSupabaseForecastRepository(schema, scope, m.client, { pageSize: 3 });
  assert.equal((await repo.getSalesHistory("2026-11-16", scope.asOfDate)).length, 5);
  assert.deepEqual(m.calls.map(call => call.range), [[0, 2], [2, 4], [4, 6]]);
  assert.ok(m.calls[0].filters.some(filter => filter[2] === "2026-11-23T00:00:00+07:00"));
  assert.ok(!m.calls[0].select?.includes("*"));
});
test("permission failure is explicit and never falls back silently", async () => {
  const m = mock([], { denied: true }); const repo = createSupabaseForecastRepository(schema, scope, m.client);
  await assert.rejects(repo.getSalesHistory("2026-11-16", scope.asOfDate), /Read denied.*RLS/);
});
test("unverified schema/calendar binding fails before sending queries", async () => {
  const m = mock([]); const repo = createSupabaseForecastRepository({}, scope, m.client);
  await assert.rejects(repo.getPromotions(), /Verified/); assert.equal(m.calls.length, 0);
  await assert.rejects(repo.getMenus(), /Verified/);
});
test("collection and page ceilings fail explicitly; streaming avoids collecting POS", async () => {
  const m = mock(rows); const repo = createSupabaseForecastRepository(schema, scope, m.client, { pageSize: 2, maxCollectedRows: 2 });
  await assert.rejects(repo.getSalesHistory("2026-11-16", scope.asOfDate), /server/);
  let count = 0; for await (const batch of repo.streamSalesHistory("2026-11-16", scope.asOfDate)) count += batch.length;
  assert.equal(count, 5);
  const capped = createSupabaseForecastRepository(schema, scope, mock(rows).client, { pageSize: 2, maxPages: 1 });
  await assert.rejects(capped.getSalesHistory("2026-11-16", scope.asOfDate), /Page limit/);
});
test("duplicate keys and concurrent count changes invalidate pagination", async () => {
  await assert.rejects(createSupabaseForecastRepository(schema, scope, mock([rows[0], rows[0]]).client).getSalesHistory("2026-11-16", scope.asOfDate), /Duplicate pagination/);
  await assert.rejects(createSupabaseForecastRepository(schema, scope, mock(rows, { changed: true }).client, { pageSize: 2 }).getSalesHistory("2026-11-16", scope.asOfDate), /changed/);
});
test("future windows are rejected before any read; snapshots use exact day", async () => {
  const m = mock([]); const repo = createSupabaseForecastRepository(schema, scope, m.client);
  await assert.rejects(repo.getSalesHistory("2026-11-16", "2027-01-01"), /future/); assert.equal(m.calls.length, 0);
  const snapshot = await repo.getInventorySnapshot(scope.asOfDate, ["I1"]); assert.equal(snapshot.status, "missing");
  assert.deepEqual(m.calls[0].filters, [["Date", "gte", scope.asOfDate], ["Date", "lte", scope.asOfDate]]);
});
test("all known table readers normalize exact verified names without writes", async () => {
  const cases = [
    { table: "Menu" as const, row: { SKU_ID: "SKU-M-A", SKU_Name: "Test" }, method: "getMenus" as const, field: "menuSkuId", expected: "SKU-M-A" },
    { table: "BOM" as const, row: { Menu_SKU_ID: "SKU-M-A", Ingredient_SKU_ID: "I1", Quantity: "0.2", UOM: "kg", "Unit_Cost ($)": "10", "Extended_Cost ($)": "2" }, method: "getBOM" as const, field: "unitCost", expected: 10 },
    { table: "SKU_Master" as const, row: { SKU_ID: "I1", SKU_Name: "Ingredient", Base_Unit: "kg", Lead_Time_Days: "2", Safety_Days_Assumed: "1", Min_Order_Purchase_Units: "3" }, method: "getSkuMaster" as const, field: "minimumPurchaseUnits", expected: 3 },
    { table: "Purchase_Orders" as const, row: { Batch_ID: "B1", SKU_ID: "I1", Order_Date: "2026-11-20", Receipt_Date: null, Qty_Base: "5", Status: "unreviewed" }, method: "getPurchaseOrders" as const, field: "quantityBase", expected: 5 },
    { table: "Weekly_Summary" as const, row: { Week_Start: "2026-11-16", Net_USD: "21,601.88" }, method: "getWeeklySummary" as const, field: "netUsd", expected: 21601.88 },
  ];
  for (const c of cases) {
    const m = mock([c.row]); const columns = Object.values(knownMappings[c.table]);
    const repo = createSupabaseForecastRepository({ [c.table]: { columns, uniqueKey: [columns[0]], dateStorage: "iso-date-text" } }, scope, m.client);
    const results = await repo[c.method](); assert.equal((results[0] as unknown as Row)[c.field], c.expected);
    assert.equal(m.calls[0].table, c.table);
  }
});
test("calendar readers require explicit verified field bindings and exclude not-yet-known events", async () => {
  const mapping = { id: "fixture ID", startDate: "fixture Start", endDate: "fixture End", knownOn: "fixture Known", menuSkuId: "fixture Menu" };
  const m = mock([{ "fixture ID": "P1", "fixture Start": "2026-11-23", "fixture End": "2026-11-29", "fixture Known": "2026-11-23", "fixture Menu": null }]);
  const meta = { columns: Object.values(mapping), uniqueKey: ["fixture ID"], mapping };
  const repo = createSupabaseForecastRepository({ Promotion: meta, Festival_Calendar: meta }, scope, m.client);
  assert.deepEqual(await repo.getPromotions(), []); assert.deepEqual(await repo.getFestivalCalendar(), []);
});
