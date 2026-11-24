import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareAuthenticatedForecastData, bangkokToday } from "./authenticatedForecastPreparation";
import { inspectAuthenticatedData } from "./authenticatedDataInspection";
import { createSupabaseForecastRepository, type ReadClient, type ReadQuery, type VerifiedSchema } from "./supabaseForecastRepository";
import { knownMappings, type Row, type TableName } from "./supabaseDataAdapter";
import { liveReadTables } from "./supabaseLiveAccess";
import type { PreparationEvidence, PreparationRequest } from "./authenticatedPreparationContract";
import type { AuthPort } from "../../lib/auth";
import { createClient } from "@supabase/supabase-js";

// Entirely synthetic fixtures. No production keys, statuses, packs or calendar names asserted.
const request: PreparationRequest = { mode: "live", historyStart: "2026-11-16", asOfDate: "2026-11-22" };
function fixtures() {
  const calendar = { id: "mock_event", startDate: "mock_start", endDate: "mock_end", knownOn: "mock_known", menuSkuId: "mock_menu" };
  const schema: VerifiedSchema = {};
  const keys: PreparationEvidence["keys"] = {};
  const columnTypes: PreparationEvidence["columnTypes"] = {};
  for (const table of liveReadTables) {
    const mapping = table in knownMappings ? { ...knownMappings[table as keyof typeof knownMappings] } as Record<string, string> : { ...calendar };
    if (table === "POS") Object.assign(mapping, { transactionStatus: "mock_status", orderId: "mock_order", lineId: "mock_line" });
    const columns = [...new Set([...Object.values(mapping), "mock_id"])];
    schema[table] = { columns, uniqueKey: ["mock_id"], mapping, dateStorage: table === "POS" ? "timestamptz" : table === "Purchase_Orders" ? "date" : "iso-date-text" };
    keys[table] = { table, schema: "public", columns: ["mock_id"], constraintName: "fixture_pkey", constraintType: "primary_key", allColumnsNotNull: true, schemaExportReference: "FIXTURE ONLY", verifiedAt: "2026-11-24T09:00:00+07:00" };
    columnTypes[table] = Object.fromEntries(columns.map(column => [column, "text"]));
  }
  columnTypes.POS!.Order_DateTime = "timestamp with time zone";
  columnTypes.Purchase_Orders!.Order_Date = "date";
  const evidence: PreparationEvidence = {
    schema, keys, columnTypes, reference: "FIXTURE ONLY", datasetClassification: "live",
    snapshot: { id: "fixture-revision", immutable: true, reference: "FIXTURE ONLY" },
    coverage: { from: request.historyStart, through: request.asOfDate, complete: true, reference: "FIXTURE ONLY" },
    pos: { statusField: "transactionStatus", lineIdentityFields: ["orderId", "lineId"], completedStatuses: ["COMPLETE"], cancelledStatuses: ["CANCEL"], refundStatuses: ["REFUND"], completedQuantityMeaning: "net-nonnegative", reference: "FIXTURE ONLY" },
    conversions: [{ fromUnit: "g", toUnit: "kg", factor: 0.001, knownOn: "2026-11-01", reference: "FIXTURE ONLY" }],
    packs: { I1: { purchaseUnit: "bag", baseUnit: "kg", baseUnitsPerPurchaseUnit: 5, knownOn: "2026-11-01", reference: "FIXTURE ONLY" } },
  };
  const rows: Partial<Record<TableName, Row[]>> = {
    Menu: [{ mock_id: 1, SKU_ID: "SKU-M-A", SKU_Name: "Fixture A" }, { mock_id: 2, SKU_ID: "SKU-M-B", SKU_Name: "Fixture B" }],
    BOM: [{ mock_id: 1, Menu_SKU_ID: "SKU-M-A", Ingredient_SKU_ID: "I1", Quantity: "200", UOM: "g", "Unit_Cost ($)": "0.01", "Extended_Cost ($)": "2" }, { mock_id: 2, Menu_SKU_ID: "SKU-M-B", Ingredient_SKU_ID: "I1", Quantity: "0.3", UOM: "kg", "Unit_Cost ($)": null, "Extended_Cost ($)": null }],
    SKU_Master: [{ mock_id: 1, SKU_ID: "I1", SKU_Name: "Fixture ingredient", Base_Unit: "kg", Lead_Time_Days: 2, Safety_Days_Assumed: 1, Min_Order_Purchase_Units: 1 }],
    SKU: [{ mock_id: 1, Date: request.asOfDate, SKU_ID: "I1", Closing_Stock: "5", Base_Unit: "kg" }],
    POS: [
      { mock_id: 1, Order_DateTime: "2026-11-16T09:00:00+07:00", Menu_SKU_ID: "SKU-M-A", Quantity: "10", Promotion_ID: null, mock_status: "COMPLETE", mock_order: "order-1", mock_line: "line-1" },
      { mock_id: 2, Order_DateTime: "2026-11-18T09:00:00+07:00", Menu_SKU_ID: "SKU-M-B", Quantity: 4, Promotion_ID: null, mock_status: "COMPLETE", mock_order: "order-1", mock_line: "line-2" },
      { mock_id: 3, Order_DateTime: "2026-11-21T09:00:00+07:00", Menu_SKU_ID: "SKU-M-A", Quantity: 100, Promotion_ID: null, mock_status: "CANCEL", mock_order: "order-2", mock_line: "line-1" },
    ],
    Promotion: [{ mock_id: 1, mock_event: "event-1", mock_start: "2026-11-23", mock_end: "2026-11-29", mock_known: "2026-11-19", mock_menu: "SKU-M-A" }],
    Festival_Calendar: [{ mock_id: 1, mock_event: "event-2", mock_start: "2026-11-23", mock_end: "2026-11-29", mock_known: "2026-11-23", mock_menu: null }],
    Purchase_Orders: [{ mock_id: 1, Batch_ID: "fixture-po", SKU_ID: "I1", Order_Date: "2026-11-20", Receipt_Date: null, Qty_Base: 20, Status: "OPEN" }],
  };
  return { evidence, rows };
}
function reader(rows: Partial<Record<TableName, Row[]>>, options: { authenticated?: boolean; cap?: number; denied?: string; ignoreDates?: boolean } = {}) {
  const calls: { table: string; cursor?: string; range?: number[]; limit?: number }[] = [];
  const client: ReadClient & { auth: Pick<AuthPort, "getUser"> } = {
    auth: { async getUser() { return { data: { user: options.authenticated === false ? null : { id: "fixture-user" } }, error: null }; } },
    from(table) {
      const call = { table } as typeof calls[number]; calls.push(call);
      return { select() {
        let data = [...(rows[table as TableName] ?? [])], from = 0, to = 0;
        const filter = (column: string, value: string, predicate: (a: string | number, b: string | number) => boolean) => { if (!options.ignoreDates) data = data.filter(row => predicate(row[column] as string, value)); return query; };
        const result = () => options.denied === table ? { status: 403, data: null, error: { code: "42501" }, count: null } : { status: 206, data: data.slice(from, Math.min(to + 1, from + (options.cap ?? 2))), error: null, count: data.length };
        const query: ReadQuery & { limit(count: number): ReadQuery } = {
          order(column, { ascending }) { data.sort((a, b) => (a[column]! < b[column]! ? -1 : a[column] === b[column] ? 0 : 1) * (ascending ? 1 : -1)); return query; },
          range(start, end) { from = start; to = end; call.range = [start, end]; return query; },
          limit(count) { from = 0; to = count - 1; call.limit = count; return query; },
          eq(c, v) { return filter(c, v, (a, b) => a === b); }, gte(c, v) { return filter(c, v, (a, b) => a >= b); }, lte(c, v) { return filter(c, v, (a, b) => a <= b); }, lt(c, v) { return filter(c, v, (a, b) => a < b); },
          or(filters) { call.cursor = filters; const match = filters.match(/^mock_id\.gt\.(\d+)$/); assert.ok(match, "Fixture only supports a single numeric cursor"); data = data.filter(row => Number(row.mock_id) > Number(match[1])); return query; },
          abortSignal() { return query; }, then(resolve, reject) { return Promise.resolve(result()).then(resolve, reject); },
        }; return query;
      } };
    },
  };
  return { client, calls };
}
async function prepare(fixture = fixtures(), options: Parameters<typeof reader>[1] = {}, scope = request) {
  const mock = reader(fixture.rows, options);
  return { result: await prepareAuthenticatedForecastData({ client: mock.client, evidence: fixture.evidence, request: scope, today: "2026-11-24" }), calls: mock.calls };
}
test("verified request streams POS into the existing weekly contract, excludes cancellations and preserves unknown PO", async () => {
  const { result, calls } = await prepare();
  assert.ok(result.modelInputDraft); assert.deepEqual(result.modelInputDraft.historyWeekly, [{ week_start: "2026-11-16", sku_id: "SKU-M-A", target_qty: 10 }, { week_start: "2026-11-16", sku_id: "SKU-M-B", target_qty: 4 }]);
  assert.equal(result.audit.posRowsRead, 3); assert.equal(result.audit.cancelledRowsExcluded, 1);
  assert.equal(result.validation.inferenceReady, false); assert.equal(result.validation.forecastSourcesReady, true);
  assert.ok("advice" in result); assert.equal(result.advice![0].pendingPurchaseOrderQuantity, null); assert.equal(result.advice![0].bomQuantity, 0.2); assert.equal(result.advice![0].baseUnitsPerPurchaseUnit, 5);
  assert.equal(result.context.promotions.length, 1); assert.equal(result.context.festivals.length, 0);
  assert.ok(calls.some(call => call.table === "POS" && call.cursor === "mock_id.gt.2")); assert.ok(calls.every(call => call.range?.[0] === 0));
});

test("11-SKU count aliases bypass numeric conversion rules and preserve Closing Stock", async () => {
  const fixture = fixtures();
  const quantities = [0, 1, 2.5, 7, 11, 12, 31.25, 100, 250, 999, 21601.88];
  const ids = quantities.map((_, index) => `TEST-COUNT-${index + 1}`);
  fixture.rows.SKU = ids.map((id, index) => ({ mock_id: index + 1, Date: request.asOfDate, SKU_ID: id, Closing_Stock: quantities[index], Base_Unit: "piece", Multiplier_To_Base: 1000 }));
  fixture.rows.SKU_Master = ids.map((id, index) => ({ mock_id: index + 1, SKU_ID: id, SKU_Name: "Fixture count ingredient", Base_Unit: "pcs.", Lead_Time_Days: 2, Safety_Days_Assumed: 1, Min_Order_Purchase_Units: 1, Multiplier_To_Base: 12 }));
  fixture.rows.BOM = ids.flatMap((id, index) => ["SKU-M-A", "SKU-M-B"].map((menu, offset) => ({ mock_id: index * 2 + offset + 1, Menu_SKU_ID: menu, Ingredient_SKU_ID: id, Quantity: 0.25, UOM: ["piece", "pcs.", "pcs"][index % 3], "Unit_Cost ($)": 2, "Extended_Cost ($)": 0.5 })));
  fixture.rows.Purchase_Orders = [];
  // An erroneous scaling entry must never be applied to equivalent spellings.
  fixture.evidence.conversions = [{ fromUnit: "piece", toUnit: "pcs.", factor: 1000, knownOn: "2026-11-01", reference: "TEST ONLY — MUST NOT APPLY" }];
  fixture.evidence.packs = Object.fromEntries(ids.map(id => [id, { purchaseUnit: "pack", baseUnit: "pcs.", baseUnitsPerPurchaseUnit: 5, knownOn: "2026-11-01", reference: "TEST ONLY" }]));
  const before = structuredClone(fixture.rows);
  const { result } = await prepare(fixture);
  assert.equal(result.validation.forecastSourcesReady, true);
  assert.ok("inventory" in result && "advice" in result && "normalizedBom" in result);
  assert.equal(result.inventory.items.length, 11);
  for (let index = 0; index < ids.length; index++) {
    const stock: { baseUnit: string; closingStock: number } = result.inventory.items.find(row => row.ingredientSkuId === ids[index])!;
    assert.equal(stock.baseUnit, "pcs"); assert.ok(Object.is(stock.closingStock, quantities[index]));
    const advice: { availableStock: number; baseUnitsPerPurchaseUnit: number | null } = result.advice!.find(row => row.ingredientSkuId === ids[index])!;
    assert.equal(advice.availableStock, quantities[index]); assert.equal(advice.baseUnitsPerPurchaseUnit, 5);
  }
  assert.ok(result.normalizedBom.every(row => row.unit === "pcs" && row.quantity === 0.25 && row.unitCost === 2));
  assert.deepEqual(fixture.rows, before);
});
test("unauthenticated access and absent authoritative schema fail before any data reads", async () => {
  const fixture = fixtures(), mock = reader(fixture.rows, { authenticated: false });
  assert.equal((await prepareAuthenticatedForecastData({ client: mock.client, evidence: fixture.evidence, request, today: "2026-11-24" })).status, "authentication_required"); assert.equal(mock.calls.length, 0);
  const authorized = reader(fixture.rows);
  assert.equal((await prepareAuthenticatedForecastData({ client: authorized.client, request, today: "2026-11-24" })).status, "schema_mismatch"); assert.equal(authorized.calls.length, 0);
});
test("guessed POS keys, missing SQL types, date storage mismatch and missing coverage are rejected", async () => {
  for (const mutate of [
    (e: PreparationEvidence) => { e.keys = {}; },
    (e: PreparationEvidence) => { e.schema.POS!.uniqueKey = ["Order_DateTime", "Menu_SKU_ID"]; },
    (e: PreparationEvidence) => { e.columnTypes.POS = {}; },
    (e: PreparationEvidence) => { e.schema.POS!.dateStorage = "date"; },
    (e: PreparationEvidence) => { e.coverage.complete = false; },
  ]) { const fixture = fixtures(); mutate(fixture.evidence); const { result, calls } = await prepare(fixture); assert.equal(result.modelInputDraft, null); assert.equal(calls.length, 0); }
});
test("Live/Simulation classification, future as-of, invalid dates and broad windows cannot fall back to Demo", async () => {
  for (const scope of [ { ...request, mode: "demo" as "live" }, { ...request, mode: "simulation" as const }, { ...request, asOfDate: "2027-12-26" }, { ...request, historyStart: "2026-02-30" }, { ...request, historyStart: "2025-01-01" } ]) {
    const { result, calls } = await prepare(fixtures(), {}, scope); assert.equal(result.modelInputDraft, null); assert.equal(result.dataSource, "supabase"); assert.equal(calls.length, 0);
  }
  const fixture = fixtures(); fixture.evidence.datasetClassification = "simulation";
  const { result } = await prepare(fixture, {}, { ...request, mode: "simulation", simulationId: "historical-fixture" });
  assert.ok(result.modelInputDraft); assert.equal(result.mode, "simulation"); assert.equal(result.simulationId, "historical-fixture");
});
test("refunds, unknown status, duplicate order lines and invalid quantities block Live output", async () => {
  for (const patch of [{ mock_status: "REFUND" }, { mock_status: "UNKNOWN" }, { Quantity: "bad" }, { Quantity: -1 }, { Menu_SKU_ID: "MISSING" }, { mock_order: "order-1", mock_line: "line-2" }]) {
    const fixture = fixtures(); Object.assign(fixture.rows.POS![0], patch); const { result } = await prepare(fixture); assert.equal(result.modelInputDraft, null); assert.equal(result.validation.forecastSourcesReady, false);
  }
});
test("missing menu weeks and missing BOM remain explicit without zero imputation", async () => {
  const fixture = fixtures(); fixture.rows.POS = fixture.rows.POS!.filter(row => row.Menu_SKU_ID !== "SKU-M-B"); fixture.rows.BOM = fixture.rows.BOM!.slice(0, 1);
  const { result } = await prepare(fixture); assert.equal(result.status, "incomplete"); assert.equal(result.audit.missingSkuWeeks, 1); assert.equal(result.modelInputDraft!.historyWeekly.length, 1);
  assert.ok(result.issues.some(row => row.code === "MISSING_MENU_BOM")); assert.equal(result.validation.forecastSourcesReady, false);
});
test("snapshot uses exact as-of; missing, duplicate SKU/day and unknown ingredient are rejected", async () => {
  for (const variant of ["missing", "duplicate", "unknown"] as const) {
    const fixture = fixtures();
    if (variant === "missing") fixture.rows.SKU![0].Date = "2026-11-21";
    if (variant === "duplicate") fixture.rows.SKU!.push({ ...fixture.rows.SKU![0], mock_id: 2 });
    if (variant === "unknown") fixture.rows.BOM![0].Ingredient_SKU_ID = "missing";
    const { result } = await prepare(fixture); assert.equal(result.validation.forecastSourcesReady, false);
  }
});
test("unit conversion requires explicit evidence; pack size never assumes a default", async () => {
  const fixture = fixtures(); fixture.evidence.conversions = [];
  assert.equal((await prepare(fixture)).result.modelInputDraft, null);
  const missingPack = fixtures(); missingPack.evidence.packs = {};
  const { result } = await prepare(missingPack); assert.ok("advice" in result); assert.equal(result.advice![0].baseUnitsPerPurchaseUnit, null); assert.ok(result.issues.some(row => row.code === "PACK_SIZE_UNKNOWN")); assert.equal(result.validation.adviceSourcesReady, false);
});
test("verified PO uses remaining quantity rather than ordered quantity; future status remains Unknown", async () => {
  for (const future of [false, true]) {
    const fixture = fixtures(), meta = fixture.evidence.schema.Purchase_Orders!;
    meta.mapping = { ...meta.mapping, pendingQuantity: "mock_remaining", statusKnownOn: "mock_known" }; meta.columns = [...meta.columns, "mock_remaining", "mock_known"];
    Object.assign(fixture.evidence.columnTypes.Purchase_Orders!, { mock_remaining: "numeric", mock_known: "date" });
    Object.assign(fixture.rows.Purchase_Orders![0], { mock_remaining: 2, mock_known: future ? "2026-11-23" : "2026-11-21" });
    fixture.evidence.pendingPO = { statusField: "status", pendingQuantityField: "pendingQuantity", knownOnField: "statusKnownOn", quantityMeaning: "remaining-in-sku-master-base-unit", statusMeaning: { OPEN: "pending" }, completeAsOf: request.asOfDate, reference: "FIXTURE ONLY" };
    const { result } = await prepare(fixture); assert.ok("advice" in result); assert.equal(result.advice![0].pendingPurchaseOrderQuantity, future ? null : 2);
  }
});
test("future POS response, malformed known-on date and permission errors never yield ready data", async () => {
  const fixture = fixtures(); fixture.rows.POS![0].Order_DateTime = "2026-11-23T01:00:00+07:00";
  assert.equal((await prepare(fixture, { ignoreDates: true })).result.modelInputDraft, null);
  const malformed = fixtures(); malformed.rows.Promotion![0].mock_known = "2026-02-30";
  assert.equal((await prepare(malformed)).result.modelInputDraft, null);
  assert.equal((await prepare(fixtures(), { denied: "POS" })).result.status, "permission_denied");
});
test("Bangkok timezone boundaries are explicit and safe inspection returns no raw data", async () => {
  assert.equal(bangkokToday(new Date("2026-11-23T18:00:00Z")), "2026-11-24");
  const fixture = fixtures(), mock = reader(fixture.rows);
  const result = await inspectAuthenticatedData(mock.client);
  assert.equal(result.status, "inspection_only"); assert.equal(result.access.reports.length, 8);
  assert.equal(result.ranges[0].minimum.day, "2026-11-16"); assert.equal(result.ranges[1].maximum.day, request.asOfDate);
  assert.doesNotMatch(JSON.stringify(result), /fixture-user|Fixture ingredient|fixture-po|access_token|refresh_token/);
  assert.ok(mock.calls.filter(call => call.limit).every(call => call.limit === 1));
});
test("keyset supports verified composite keys and safely quotes cursor literals", async () => {
  const cursors: string[] = [], ranges: number[][] = [];
  let page = 0;
  const schema: VerifiedSchema = { POS: { columns: [...Object.values(knownMappings.POS), "bucket", "mock_id"], uniqueKey: ["bucket", "mock_id"], dateStorage: "timestamptz" } };
  const rows = [1, 2].map(mock_id => ({ bucket: 'group,"\\x', mock_id, Order_DateTime: "2026-11-16T00:00:00+07:00", Menu_SKU_ID: "SKU-M-A", Quantity: 1, Promotion_ID: null }));
  const client: ReadClient = { from() { return { select() {
    const index = page++; const query: ReadQuery = { order() { return query; }, range(a, b) { ranges.push([a, b]); return query; }, eq() { return query; }, gte() { return query; }, lte() { return query; }, lt() { return query; }, or(value) { cursors.push(value); return query; }, then(resolve, reject) { return Promise.resolve({ status: 206, error: null, data: [rows[index]], count: 2 - index }).then(resolve, reject); } }; return query;
  } }; } };
  const repo = createSupabaseForecastRepository(schema, { ...request, mode: "live", today: "2026-11-24" }, client, { pagination: "keyset", pageSize: 1 });
  assert.equal((await repo.getSalesHistory(request.historyStart, request.asOfDate)).length, 2);
  assert.equal(cursors[0], 'bucket.gt."group,\\"\\\\x",and(bucket.eq."group,\\"\\\\x",mock_id.gt.1)'); assert.deepEqual(ranges, [[0, 0], [0, 0]]);
});
test("read budgets reject oversized tables before exposing partial batches", async () => {
  const fixture = fixtures(), mock = reader(fixture.rows);
  const repo = createSupabaseForecastRepository(fixture.evidence.schema, { ...request, mode: "live", today: "2026-11-24" }, mock.client, { pagination: "keyset", maxReadRows: 1 });
  await assert.rejects(repo.getMenus(), /budget exceeded/);
});

test("real SDK serializes composite keyset filters and bounded ranges against a mock transport", async () => {
  let calls = 0;
  const client = createClient("https://fixture.invalid", "sb_publishable_fixture_only", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input) => {
      const url = new URL(String(input)); const index = calls++;
      assert.equal(url.hostname, "fixture.invalid"); assert.equal(url.searchParams.get("limit"), "1"); assert.equal(url.searchParams.get("offset"), "0");
      assert.equal(url.searchParams.get("order"), "bucket.asc,mock_id.asc");
      if (index === 1) assert.equal(url.searchParams.get("or"), '(bucket.gt."A",and(bucket.eq."A",mock_id.gt.1))');
      return new Response(JSON.stringify([{ bucket: "A", mock_id: index + 1, Order_DateTime: "2026-11-16T00:00:00+07:00", Menu_SKU_ID: "SKU-M-A", Quantity: 1, Promotion_ID: null }]), { status: 206, headers: { "Content-Type": "application/json", "Content-Range": `0-0/${2 - index}` } });
    } },
  });
  const schema: VerifiedSchema = { POS: { columns: [...Object.values(knownMappings.POS), "bucket", "mock_id"], uniqueKey: ["bucket", "mock_id"], dateStorage: "timestamptz" } };
  const repository = createSupabaseForecastRepository(schema, { ...request, mode: "live", today: "2026-11-24" }, client as unknown as ReadClient, { pagination: "keyset", pageSize: 1 });
  assert.equal((await repository.getSalesHistory(request.historyStart, request.asOfDate)).length, 2); assert.equal(calls, 2);
});

test("keyset count changes and repeated keys invalidate the run instead of publishing partial history", async () => {
  for (const variant of ["changed-count", "repeated-key"] as const) {
    let calls = 0;
    const client = createClient("https://fixture.invalid", "sb_publishable_fixture_only", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: async () => {
        const index = calls++;
        return new Response(JSON.stringify([{ mock_id: variant === "repeated-key" ? 1 : index + 1, Order_DateTime: "2026-11-16T00:00:00+07:00", Menu_SKU_ID: "SKU-M-A", Quantity: 1, Promotion_ID: null }]), { status: 206, headers: { "Content-Type": "application/json", "Content-Range": `0-0/${index === 0 || variant === "changed-count" ? 2 : 1}` } });
      } },
    });
    const schema: VerifiedSchema = { POS: { columns: [...Object.values(knownMappings.POS), "mock_id"], uniqueKey: ["mock_id"], dateStorage: "timestamptz" } };
    const repository = createSupabaseForecastRepository(schema, { ...request, mode: "live", today: "2026-11-24" }, client as unknown as ReadClient, { pagination: "keyset", pageSize: 1 });
    await assert.rejects(repository.getSalesHistory(request.historyStart, request.asOfDate), variant === "changed-count" ? /Data changed/ : /Duplicate pagination key/);
    assert.equal(calls, 2);
  }
});
