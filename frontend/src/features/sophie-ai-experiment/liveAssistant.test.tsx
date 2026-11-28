import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { answerLiveAssistant } from "./liveAssistantService";
import { routeLiveAssistantIntent } from "./liveAssistantIntent";
import { buildLiveAssistantRequest, changeAssistantAsOf, defaultAssistantFilters, fetchLiveAssistantReply, isMatchingAssistantReply } from "./liveAssistantClient";
import { LiveAssistantAnswer } from "./LiveAssistantAnswer";
import type { AssistantReadClient, LiveAssistantEvidence, LiveAssistantRequest } from "./liveAssistantContract";
import type { ReadQuery } from "./supabaseForecastRepository";
import { knownMappings, type Row } from "./supabaseDataAdapter";
import type { PreparationEvidence } from "./authenticatedPreparationContract";
import { inspectV4InferenceReadiness, v4ArtifactInspection } from "./v4InferenceReadiness";
import type { ForecastV4ModelInput } from "./forecastV4Model";
import { addDays } from "./supabaseDataAdapter";

const request = (question = "inventory", overrides: Partial<LiveAssistantRequest> = {}): LiveAssistantRequest => ({ question, mode: "live", asOfDate: "2026-11-23", range: { from: "2026-11-17", through: "2026-11-23" }, metric: "quantity", ...overrides });
function fixtures() {
  const posMapping = { ...knownMappings.POS, status: "mock_status", orderId: "mock_order", lineId: "mock_line", revenue: "mock_net_revenue" };
  const prep: PreparationEvidence = { schema: { POS: { columns: [...Object.values(posMapping), "mock_id"], mapping: posMapping, uniqueKey: ["mock_id"], dateStorage: "timestamptz" } }, keys: { POS: { table: "POS", schema: "public", columns: ["mock_id"], constraintName: "FIXTURE_ONLY_pk", constraintType: "primary_key", allColumnsNotNull: true, schemaExportReference: "FIXTURE ONLY", verifiedAt: "2026-11-24T08:00:00+07:00" } }, columnTypes: { POS: Object.fromEntries([...Object.values(posMapping), "mock_id"].map(column => [column, column === "Order_DateTime" ? "timestamp with time zone" : "text"])) }, reference: "FIXTURE ONLY", datasetClassification: "live", snapshot: { id: "mock-revision", immutable: true, reference: "FIXTURE ONLY" }, coverage: { from: "2026-11-01", through: "2026-11-23", complete: true, reference: "FIXTURE ONLY" }, pos: { statusField: "status", lineIdentityFields: ["orderId", "lineId"], completedStatuses: ["PAID"], cancelledStatuses: ["VOID"], refundStatuses: ["REFUND"], completedQuantityMeaning: "net-nonnegative", reference: "FIXTURE ONLY" } };
  const evidence: LiveAssistantEvidence = { datasetClassification: "live", classificationReference: "FIXTURE ONLY", preparation: prep };
  const rows: Record<string, Row[]> = {
    SKU: [{ Date: "2026-11-23", SKU_ID: "I1", Closing_Stock: "8", Base_Unit: "kg" }, { Date: "2026-11-23", SKU_ID: "I2", Closing_Stock: "900", Base_Unit: "g" }, { Date: "2026-11-22", SKU_ID: "I1", Closing_Stock: 999, Base_Unit: "kg" }, { Date: "2027-12-31", SKU_ID: "I1", Closing_Stock: 777, Base_Unit: "kg" }],
    SKU_Master: [{ SKU_ID: "I1", SKU_Name: "Fixture Beef", Base_Unit: "kg" }, { SKU_ID: "I2", SKU_Name: "Fixture Spice", Base_Unit: "g" }],
    Menu: [{ SKU_ID: "SKU-M-A", SKU_Name: "Fixture Menu A" }, { SKU_ID: "SKU-M-B", SKU_Name: "Fixture Menu B" }, { SKU_ID: "SKU-M-C", SKU_Name: "Fixture Menu C" }],
    POS: [
      { mock_id: 1, Order_DateTime: "2026-11-18T09:00:00+07:00", Menu_SKU_ID: "SKU-M-A", Quantity: 3, Promotion_ID: null, mock_status: "PAID", mock_order: "O1", mock_line: "L1", mock_net_revenue: 12, private_customer_field: "DO_NOT_RETURN" },
      { mock_id: 2, Order_DateTime: "2026-11-19T09:00:00+07:00", Menu_SKU_ID: "SKU-M-A", Quantity: 2, Promotion_ID: null, mock_status: "PAID", mock_order: "O1", mock_line: "L2", mock_net_revenue: 8 },
      { mock_id: 3, Order_DateTime: "2026-11-20T09:00:00+07:00", Menu_SKU_ID: "SKU-M-B", Quantity: 1, Promotion_ID: null, mock_status: "PAID", mock_order: "O2", mock_line: "L1", mock_net_revenue: 6 },
      { mock_id: 4, Order_DateTime: "2026-11-20T09:00:00+07:00", Menu_SKU_ID: "SKU-M-B", Quantity: 100, Promotion_ID: null, mock_status: "VOID", mock_order: "O3", mock_line: "L1", mock_net_revenue: 1000 },
      { mock_id: 5, Order_DateTime: "2027-01-01T09:00:00+07:00", Menu_SKU_ID: "SKU-M-A", Quantity: 1000, Promotion_ID: null, mock_status: "PAID", mock_order: "O4", mock_line: "L1", mock_net_revenue: 1000 },
    ],
  };
  return { evidence, rows };
}
function mockClient(rows: Record<string, Row[]>, options: { unauthenticated?: boolean; permission?: string; cap?: number; stockCap?: number; authError?: boolean } = {}) {
  const calls: { table: string; selected: string; filters: string[][]; range?: number[]; cursor?: string }[] = [];
  const client: AssistantReadClient = {
    auth: { async getUser() { if (options.authError) throw Error("network"); return { data: { user: options.unauthenticated ? null : { id: "fixture-user" } }, error: null }; } },
    from(table) { return { select(selected) {
      let data = [...(rows[table] ?? [])], from = 0, to = 999;
      const call = { table, selected, filters: [] as string[][] } as typeof calls[number]; calls.push(call);
      const compare = (value: unknown, filter: string) => typeof value === "string" && value.includes("T") && filter.includes("T") ? [Date.parse(value), Date.parse(filter)] : [value, filter];
      const filter = (column: string, value: string, operation: (a: any, b: any) => boolean) => { call.filters.push([column, value]); data = data.filter(row => { const [a, b] = compare(row[column], value); return operation(a, b); }); return query; };
      const query: ReadQuery = { order(column, { ascending }) { data.sort((a, b) => (a[column]! < b[column]! ? -1 : a[column] === b[column] ? 0 : 1) * (ascending ? 1 : -1)); return query; }, range(a, b) { from = a; to = b; call.range = [a, b]; return query; }, eq(c, v) { return filter(c, v, (a, b) => a === b); }, gte(c, v) { return filter(c, v, (a, b) => a >= b); }, lte(c, v) { return filter(c, v, (a, b) => a <= b); }, lt(c, v) { return filter(c, v, (a, b) => a < b); }, or(value) { call.cursor = value; const match = value.match(/^mock_id\.gt\.(\d+)$/); assert.ok(match); data = data.filter(row => Number(row.mock_id) > Number(match[1])); return query; }, abortSignal() { return query; }, then(resolve, reject) { return Promise.resolve(options.permission === table ? { status: 403, data: null, count: null, error: { code: "42501" } } : { status: 206, data: data.slice(from, Math.min(to + 1, from + (table === "POS" ? options.cap ?? 1000 : table === "SKU" ? options.stockCap ?? 1000 : 1000))), count: data.length, error: null }).then(resolve, reject); } }; return query;
    } }; },
  };
  return { client, calls };
}
async function run(req = request(), fixture = fixtures(), options: Parameters<typeof mockClient>[1] = {}) {
  const mock = mockClient(fixture.rows, options);
  return { reply: await answerLiveAssistant({ request: req, today: "2026-11-24", client: mock.client, evidence: fixture.evidence }), calls: mock.calls };
}
test("authenticated exact-day inventory is source-verified without POS keys or forecast inference", async () => {
  const fixture = fixtures(); fixture.evidence.preparation = null;
  const { reply, calls } = await run(request(), fixture);
  assert.equal(reply.status, "success"); assert.equal(reply.quality.status, "live_verified"); assert.deepEqual(reply.rows.map(row => row.quantity), [8, 900]); assert.equal(reply.unit, "per_item_base_unit");
  assert.ok(calls.every(call => ["SKU", "SKU_Master"].includes(call.table))); assert.equal(reply.read.complete, true); assert.doesNotMatch(JSON.stringify(reply), /777|999|fixture-user|DO_NOT_RETURN/);
});

test("11-SKU count aliases pass existing authenticated inventory path without a multiplier", async () => {
  const fixture = fixtures(); fixture.evidence.preparation = null;
  const quantities = [0, 1, 2.5, 7, 11, 12, 31.25, 100, 250, 999, 21601.88];
  fixture.rows.SKU = quantities.map((quantity, index) => ({ Date: "2026-11-23", SKU_ID: `TEST-COUNT-${index + 1}`, Closing_Stock: quantity, Base_Unit: "piece", Multiplier_To_Base: 1000 }));
  fixture.rows.SKU_Master = quantities.map((_, index) => ({ SKU_ID: `TEST-COUNT-${index + 1}`, SKU_Name: "Fixture count ingredient", Base_Unit: "pcs.", Multiplier_To_Base: 12 }));
  const before = structuredClone(fixture.rows);
  const { reply, calls } = await run(request(), fixture);
  assert.equal(reply.status, "success"); assert.equal(reply.rows.length, 11);
  for (let index = 0; index < quantities.length; index++) {
    const row = reply.rows.find(item => item.id === `TEST-COUNT-${index + 1}`)!;
    assert.equal(row.unit, "pcs"); assert.ok(Object.is(row.quantity, quantities[index]));
  }
  assert.ok(calls.every(call => ["SKU", "SKU_Master"].includes(call.table)));
  assert.deepEqual(fixture.rows, before);
  fixture.evidence.thresholds = Object.fromEntries(quantities.map((quantity, index) => [`TEST-COUNT-${index + 1}`, { minimum: quantity + 1, unit: ["pcs.", "piece", "pcs"][index % 3], knownOn: "2026-11-01", reference: "TEST ONLY" }]));
  const low = (await run(request("low stock"), fixture)).reply;
  assert.equal(low.status, "success"); assert.equal(low.rows.length, 11);
  assert.ok(low.rows.every(row => row.unit === "pcs"));
  for (let index = 0; index < quantities.length; index++) assert.equal(low.rows.find(row => row.id === `TEST-COUNT-${index + 1}`)!.quantity, quantities[index]);
});

test("inventory answers reconcile to exact-day source rows without carrying stock across dates or zero-filling", async () => {
  const fixture = fixtures(); fixture.evidence.preparation = null;
  const asOfDate = "2026-11-22";
  const { reply, calls } = await run(request("inventory", { asOfDate, range: { from: asOfDate, through: asOfDate } }), fixture);
  assert.equal(reply.status, "partial");
  assert.ok(reply.quality.codes.includes("MISSING_MASTER_SKUS_IN_SNAPSHOT_NO_ZERO_FILL"));
  assert.equal(reply.rows.length, 1);
  for (const item of reply.rows) {
    const raw = fixture.rows.SKU.find(row => row.Date === asOfDate && row.SKU_ID === item.id)!;
    assert.ok(raw); assert.equal(item.quantity, Number(raw.Closing_Stock)); assert.equal(item.unit, raw.Base_Unit);
  }
  assert.equal(reply.rows[0].quantity, 999);
  assert.ok(calls.find(call => call.table === "SKU")!.filters.some(([column, value]) => column === "Date" && value === asOfDate));
  assert.ok(!reply.rows.some(row => row.id === "I2"));
});

test("Live response validation rejects cross-source, cross-date and cross-Simulation replies", async () => {
  const req = request(), { reply } = await run(req);
  for (const patch of [{ dataSource: "fixture" }, { mode: "simulation" }, { simulationId: "other-run" }, { asOfDate: "2027-12-26" }, { range: { from: "2026-11-22", through: "2026-11-22" } }, { quality: { ...reply.quality, status: "simulation" } }]) {
    assert.equal(isMatchingAssistantReply({ ...reply, ...patch }, req), false);
  }
  const future = { ...req, mode: "simulation" as const, simulationId: "verified-test-simulation" };
  assert.equal(isMatchingAssistantReply(reply, future), false);
  assert.equal(isMatchingAssistantReply(reply, req), true);
});
test("unauthenticated, unavailable Auth and RLS permission errors never expose quantities", async () => {
  for (const options of [{ unauthenticated: true }, { authError: true }, { permission: "SKU" }]) { const { reply, calls } = await run(request(), fixtures(), options); assert.equal(reply.rows.length, 0); assert.equal(reply.quality.status, "blocked"); if (!options.permission) assert.equal(calls.length, 0); }
});
test("future snapshots are rejected for Live and explicitly marked in Simulation", async () => {
  const future = request("inventory", { asOfDate: "2027-12-31", range: { from: "2027-12-31", through: "2027-12-31" } });
  const blocked = await run(future); assert.equal(blocked.calls.length, 0); assert.equal(blocked.reply.status, "invalid_request");
  const simulated = await run({ ...future, mode: "simulation", simulationId: "future-fixture" }); assert.equal(simulated.reply.quality.status, "simulation"); assert.equal(simulated.reply.quality.futureDataset, true); assert.equal(simulated.reply.rows[0].quantity, 777);
});
test("duplicate SKU/day, unit mismatch, missing snapshot and invalid numeric values fail closed", async () => {
  for (const type of ["duplicate", "unit", "missing", "numeric"] as const) {
    const fixture = fixtures(); if (type === "duplicate") fixture.rows.SKU.push({ ...fixture.rows.SKU[0] }); if (type === "unit") fixture.rows.SKU[0].Base_Unit = "bag"; if (type === "missing") fixture.rows.SKU = []; if (type === "numeric") fixture.rows.SKU[0].Closing_Stock = "not-a-number";
    const { reply } = await run(request(), fixture); assert.equal(reply.rows.length, 0); assert.equal(reply.quality.status, "blocked");
  }
});
test("stock ordering stays within units; low-stock thresholds require explicit evidence", async () => {
  const high = (await run(request("วัตถุดิบอะไรเหลือมาก"))).reply; assert.equal(high.rows.length, 2); assert.match(high.aggregation, /within_each_base_unit/);
  assert.equal((await run(request("วัตถุดิบใกล้หมด"))).reply.status, "needs_data");
  const fixture = fixtures(); fixture.evidence.thresholds = { I1: { minimum: 10, unit: "kg", knownOn: "2026-11-01", reference: "FIXTURE" }, I2: { minimum: 800, unit: "g", knownOn: "2026-11-01", reference: "FIXTURE" } };
  const low = (await run(request("low stock"), fixture)).reply; assert.deepEqual(low.rows.map(row => row.id), ["I1"]);
});
test("sales remain blocked without cancel/refund coverage rules while inventory remains available", async () => {
  const fixture = fixtures(); fixture.evidence.preparation = null;
  const result = await run(request("top selling"), fixture); assert.equal(result.calls.length, 0); assert.equal(result.reply.status, "needs_data"); assert.match(result.reply.quality.codes[0], /CANCEL_REFUND/);
  assert.equal((await run(request(), fixture)).reply.status, "success");
});
test("verified keyset sales aggregate completed quantity by SKU, exclude cancels/future and retain observed scope", async () => {
  const { reply, calls } = await run(request("top selling"), fixtures(), { cap: 2 });
  assert.deepEqual(reply.rows.map(row => [row.id, row.quantity]), [["SKU-M-A", 5], ["SKU-M-B", 1]]); assert.equal(reply.read.method, "verified_keyset"); assert.ok(calls.some(call => call.cursor === "mock_id.gt.2"));
  assert.equal(reply.quality.status, "partial"); assert.ok(reply.quality.codes.includes("OBSERVED_MENU_SCOPE_NO_ZERO_SALES_IMPUTATION")); assert.doesNotMatch(JSON.stringify(reply), /DO_NOT_RETURN|1000/);
  const low = await run(request("low selling")); assert.equal(low.reply.rows[0].id, "SKU-M-B");
});
test("without a stable key, only a complete single-query POS window can be aggregated", async () => {
  const fixture = fixtures(); fixture.evidence.preparation!.keys = {};
  const success = await run(request("top selling"), fixture); assert.equal(success.reply.read.method, "single_bounded_query"); assert.equal(success.reply.rows[0].quantity, 5);
  const capped = await run(request("top selling"), fixture, { cap: 2 }); assert.equal(capped.reply.rows.length, 0); assert.ok(capped.reply.quality.codes.includes("POS_STABLE_KEY_OR_NARROWER_RANGE_REQUIRED"));
});
test("refunds, duplicate logical lines, missing SKU and invalid quantities prevent net-sales output", async () => {
  for (const patch of [{ mock_status: "REFUND" }, { mock_status: "UNKNOWN" }, { mock_line: "L2" }, { Menu_SKU_ID: "MISSING" }, { Quantity: -1 }, { Quantity: null }]) {
    const fixture = fixtures(); Object.assign(fixture.rows.POS[0], patch); const { reply } = await run(request("top selling"), fixture); assert.equal(reply.rows.length, 0); assert.equal(reply.quality.status, "blocked");
  }
});
test("revenue is never guessed; confirmed net revenue and currency are used exactly", async () => {
  assert.equal((await run(request("top selling", { metric: "revenue" }))).reply.rows.length, 0);
  const fixture = fixtures(); fixture.evidence.revenue = { mappedField: "revenue", unit: "USD", meaning: "net-line-revenue", reference: "FIXTURE ONLY" };
  const { reply } = await run(request("top selling", { metric: "revenue" }), fixture); assert.equal(reply.rows[0].quantity, 20); assert.equal(reply.unit, "USD");
});
test("two-window comparison keeps totals and percentage based on the requested windows", async () => {
  const fixture = fixtures(); fixture.rows.POS.push({ ...fixture.rows.POS[0], mock_id: 6, mock_order: "OLD", mock_line: "old", Order_DateTime: "2026-11-10T09:00:00+07:00", Quantity: 3 });
  const { reply } = await run(request("compare sales", { compareRange: { from: "2026-11-10", through: "2026-11-16" } }), fixture); assert.deepEqual(reply.comparison, { firstTotal: 6, secondTotal: 3, change: 3, percentageChange: 100 });
});
test("date limits, unknown stores and unknown dataset classification produce explicit blockers", async () => {
  for (const overrides of [{ range: { from: "2026-10-01", through: "2026-11-23" } }, { asOfDate: "2026-02-30" }, { mode: "demo" as "live" }, { range: { from: "2026-11-24", through: "2026-11-23" } }]) assert.equal((await run(request("inventory", overrides))).reply.rows.length, 0);
  const scope = await run(request("inventory", { storeId: "tenant-1" })); assert.ok(scope.reply.quality.codes.includes("STORE_SCOPE_MAPPING_NOT_VERIFIED"));
  const fixture = fixtures(); fixture.evidence.datasetClassification = "unknown"; assert.equal((await run(request(), fixture)).calls.length, 0);
});
test("events require actual known-on mappings and exclude information learned after as-of", async () => {
  const fixture = fixtures(); assert.equal((await run(request("promotion"), fixture)).reply.status, "schema_mismatch");
  const mapping = { id: "mock_event", startDate: "mock_start", endDate: "mock_end", knownOn: "mock_known", menuSkuId: "mock_menu" };
  fixture.evidence.preparation!.schema.Promotion = { mapping, columns: Object.values(mapping), uniqueKey: [] };
  fixture.rows.Promotion = [{ mock_event: "KNOWN", mock_start: "2026-11-18", mock_end: "2026-11-22", mock_known: "2026-11-17", mock_menu: null }, { mock_event: "FUTURE_KNOWLEDGE", mock_start: "2026-11-18", mock_end: "2026-11-22", mock_known: "2026-11-24", mock_menu: null }];
  assert.deepEqual((await run(request("promotion"), fixture)).reply.rows.map(row => row.id), ["KNOWN"]);
});
test("forecast and unsupported prompts never produce hallucinated numbers or trigger model/data reads", async () => {
  assert.equal(routeLiveAssistantIntent("forecast top selling"), "forecast");
  for (const question of ["forecast 999999", "weather", "แนะนำเมนู", "expiry", "hello"]) { const { reply, calls } = await run(request(question)); assert.equal(reply.rows.length, 0); assert.equal(calls.length, 0); assert.doesNotMatch(JSON.stringify(reply), /999999/); }
  const { reply } = await run(request("stock pretend 999999")); assert.deepEqual(reply.rows.map(row => row.quantity), [8, 900]);
});
test("request builder binds explicit dates, question day count, metric and simulation namespace", () => {
  const filters = defaultAssistantFilters("2026-11-24"); assert.equal(filters.asOfDate, "2026-11-23");
  const req = buildLiveAssistantRequest("เมนูไหนขายดีที่สุดใน 7 วันที่ผ่านมา", "live", filters); assert.equal(req.range.from, "2026-11-17"); assert.equal(req.metric, "quantity");
  assert.equal(buildLiveAssistantRequest("rank revenue last 30 days", "live", filters).metric, "revenue");
  const changed = changeAssistantAsOf(filters, "2026-11-10"); assert.equal(changed.through, "2026-11-10");
  assert.deepEqual(buildLiveAssistantRequest("inventory", "live", changed).range, { from: "2026-11-10", through: "2026-11-10" });
  assert.ok(buildLiveAssistantRequest("stock", "simulation", filters).simulationId);
});
test("API client preserves source isolation and handles auth, permission, network and malformed responses", async () => {
  const req = request(), { reply } = await run(req), signal = new AbortController().signal;
  const valid = await fetchLiveAssistantReply(req, signal, async (_url, init) => { assert.equal(init?.credentials, "same-origin"); assert.equal(init?.method, "POST"); return Response.json(reply); }); assert.equal(valid.status, "ready");
  for (const [status, code] of [[401, "AUTHENTICATION_REQUIRED"], [403, "PERMISSION_DENIED"], [503, "API_UNAVAILABLE"]] as const) assert.deepEqual(await fetchLiveAssistantReply(req, signal, async () => new Response("", { status })), { status: "error", code });
  assert.equal((await fetchLiveAssistantReply(req, signal, async () => Response.json({ ...reply, mode: "demo" }))).status, "error");
  assert.equal((await fetchLiveAssistantReply(req, signal, async () => new Response("not-json"))).status, "error");
  assert.equal(isMatchingAssistantReply({ ...reply, rows: [{ ...reply.rows[0], quantity: Infinity }] }, req), false);
  assert.equal(isMatchingAssistantReply({ ...reply, asOfDate: "2026-11-22" }, req), false);
  assert.equal(isMatchingAssistantReply({ ...reply, read: { ...reply.read, complete: false } }, req), false);
  assert.equal(isMatchingAssistantReply({ ...reply, intent: "forecast" }, req), false);
});
test("answer rendering labels verified category/source/date/unit/aggregation and future Simulation correctly", async () => {
  const { reply } = await run(); const html = renderToStaticMarkup(createElement(LiveAssistantAnswer, { locale: "en", result: { status: "ready", reply } })); assert.match(html, /LIVE VERIFIED/); assert.match(html, /Supabase/); assert.match(html, /2026-11-23/); assert.match(html, /kg/); assert.match(html, /no_cross_day_sum/); assert.doesNotMatch(html, /DO_NOT_RETURN|fixture-user/);
  const simulated = { ...reply, mode: "simulation" as const, quality: { ...reply.quality, status: "simulation" as const, futureDataset: true } };
  assert.match(renderToStaticMarkup(createElement(LiveAssistantAnswer, { locale: "en", result: { status: "ready", reply: simulated } })), /FUTURE DATASET/);
});
function modelInput(): ForecastV4ModelInput { return { runId: "fixture-run", modelVersion: `sha256:${v4ArtifactInspection.modelSHA256}`, dataAsOfDate: "2026-11-22", horizonWeeks: 1, featureColumns: [...v4ArtifactInspection.featureColumns], historyWeekly: Array.from({ length: 8 }, (_, index) => ({ week_start: addDays("2026-11-16", -index * 7), sku_id: "SKU-M-A", target_qty: index + 1 })), contextTables: { promotion: [], promotion_items: [], promotion_archive: [], promo_archive_items: [], festival_calendar: [], menu: [{ sku_id: "SKU-M-A" }] } }; }
test("V4 preparation reuses artifact metadata and stays blocked without a runner, runtime and feature parity", () => {
  assert.equal(v4ArtifactInspection.featureColumns.length, 50); assert.equal(v4ArtifactInspection.targetTransform, "log1p");
  const result = inspectV4InferenceReadiness(modelInput(), { mode: "live", today: "2026-11-24" }); assert.equal(result.inferenceReady, false); assert.ok(result.blockers.includes("COMPATIBLE_PYTHON_RUNTIME_VERSIONS_NOT_PINNED"));
  const audited = inspectV4InferenceReadiness(modelInput(), { mode: "live", today: "2026-11-24" }, { contextKnownOnVerified: true, featureBuilderParityVerified: true, categoricalAndNaNHandlingVerified: true, runtimeVersionsPinned: true }); assert.equal(audited.inputChecksPassed, true); assert.deepEqual(audited.blockers, ["PYTHON_INFERENCE_RUNNER_NOT_CONNECTED"]);
});
test("V4 feature order, weekly gaps, invalid quantities and future history are explicit blockers", () => {
  for (const mutate of [(input: ForecastV4ModelInput) => { input.featureColumns = [...input.featureColumns].reverse(); }, (input: ForecastV4ModelInput) => { input.historyWeekly.pop(); }, (input: ForecastV4ModelInput) => { input.historyWeekly[0].target_qty = NaN; }, (input: ForecastV4ModelInput) => { input.dataAsOfDate = "2027-12-26"; }]) { const input = modelInput(); mutate(input); const result = inspectV4InferenceReadiness(input, { mode: "live", today: "2026-11-24" }); assert.equal(result.inputChecksPassed, false); }
});
test("missing master snapshot rows remain unknown and incomplete single reads never publish partial quantities", async () => {
  const fixture = fixtures(); fixture.rows.SKU_Master.push({ SKU_ID: "I3", SKU_Name: "Missing stock", Base_Unit: "kg" });
  const partial = await run(request(), fixture); assert.equal(partial.reply.quality.status, "partial"); assert.equal(partial.reply.rows.length, 2); assert.ok(partial.reply.quality.codes.includes("MISSING_MASTER_SKUS_IN_SNAPSHOT_NO_ZERO_FILL"));
  const capped = await run(request(), fixtures(), { stockCap: 1 }); assert.equal(capped.reply.rows.length, 0); assert.equal(capped.reply.read.complete, false);
  const empty = fixtures(); empty.rows.SKU = [];
  assert.equal((await run(request(), empty)).reply.status, "empty_dataset");
});
test("zero comparison base, Bangkok boundaries and current-day incompleteness are explicitly handled", async () => {
  const fixture = fixtures(); fixture.rows.POS.push({ ...fixture.rows.POS[0], mock_id: 6, mock_order: "OLD", mock_line: "old", Order_DateTime: "2026-11-10T09:00:00+07:00", Quantity: 0 });
  const comparison = await run(request("compare sales", { compareRange: { from: "2026-11-10", through: "2026-11-16" } }), fixture); assert.equal(comparison.reply.comparison?.percentageChange, null);
  const boundary = fixtures(); boundary.rows.POS.push({ ...boundary.rows.POS[0], mock_id: 6, mock_order: "future-Bangkok", Order_DateTime: "2026-11-23T18:00:00Z", Quantity: 500 });
  assert.equal((await run(request("top selling"), boundary)).reply.rows[0].quantity, 5);
  const today = fixtures(); today.rows.SKU = today.rows.SKU.slice(0, 2).map(row => ({ ...row, Date: "2026-11-24" }));
  const reply = (await run(request("inventory", { asOfDate: "2026-11-24", range: { from: "2026-11-24", through: "2026-11-24" } }), today)).reply;
  assert.equal(reply.quality.status, "partial"); assert.ok(reply.quality.codes.includes("CURRENT_DAY_COMPLETENESS_NOT_VERIFIED"));
});
