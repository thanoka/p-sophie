import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { runLiveForecastPipeline, type LiveForecastRequest, type Phase7Sources } from "./liveForecastPipeline";
import { localV4ModelVersion, type LocalV4Output } from "./localV4Inference";
import { inspectLiveForecastPreflight } from "./liveForecastPreflight";
import { createSuggestAdviceFixture } from "./suggestAdviceFixtures";
import { asAsyncAdviceHistoryRepository, createAdviceHistoryRepository } from "./adviceHistoryRepository";
import { addDays, knownMappings } from "./supabaseDataAdapter";
import type { ReadClient } from "./supabaseForecastRepository";
import fixture from "./forecastV4Fixture.json";

const request = (): LiveForecastRequest => ({ mode: "simulation", simulationId: "phase7-test-only", runId: "phase7-unit-test", asOfDate: "2026-11-22", historyStart: "2026-09-28", horizonWeeks: 1 });
const auth = { async getUser() { return { data: { user: { id: "test-user" } }, error: null }; } };
function sources(): Phase7Sources {
  const { forecast: unused, analysisId: unusedId, generatedAt: unusedTime, ...advice } = createSuggestAdviceFixture();
  void unused; void unusedId; void unusedTime;
  return { mode: "simulation", simulationId: request().simulationId!, dataSource: "fixture", advice,
    inference: { blockers: [], audit: { contextKnownOnVerified: true, featureBuilderParityVerified: true, categoricalAndNaNHandlingVerified: true, runtimeVersionsPinned: true, modelTrainingThrough: "2026-09-01", modelTrainingCutoffReference: "TEST ONLY" },
      input: { runId: request().runId, modelVersion: localV4ModelVersion, dataAsOfDate: request().asOfDate, horizonWeeks: 1, featureColumns: fixture.modelInfo.feature_columns,
        historyWeekly: advice.menus.flatMap(menu => Array.from({ length: 8 }, (_, lag) => ({ week_start: addDays("2026-11-16", -lag * 7), sku_id: menu.menuSkuId, target_qty: 1 }))),
        contextTables: { menu: advice.menus.map(row => ({ sku_id: row.menuSkuId })), promotion: [], promotion_items: [], promotion_archive: [], promo_archive_items: [], festival_calendar: [] } },
    },
  };
}
function output(): LocalV4Output {
  return { execution: "local_lightgbm_v4", origin: "historical_simulation", runId: request().runId, modelVersion: localV4ModelVersion, modelTrainingPerformed: false, rowCount: 2,
    manifest: { model_variant: "Log_L2", model_artifact_version: localV4ModelVersion, target_transform: "log1p", forecast_method: "Recursive multi-week forecast", forecast_weeks: 1, stock_as_of_date: request().asOfDate, last_observed_week: "2026-11-16", first_forecast_week: "2026-11-23", forecast_end_date: "2026-11-29" },
    skuCatalog: { "SKU-M-STEAK": { unit: "units" }, "SKU-M-BURGER": { unit: "units" } },
    csv: "week_start,menu_id,horizon_wk,forecast_qty\n2026-11-23,SKU-M-STEAK,1,100\n2026-11-23,SKU-M-BURGER,1,50\n",
  };
}
function run(prepared = sources(), scopedRequest = request(), predict = async () => output()) {
  return runLiveForecastPipeline({ auth, request: scopedRequest, today: "2026-11-24", analysisId: "phase7-analysis-test-only", generatedAt: "2026-11-24T12:00:00+07:00", locale: "th", prepare: async () => prepared, predict });
}

test("end-to-end existing Forecast -> shared ingredient demand -> Messenger, without automatic History writes", async () => {
  const repo = asAsyncAdviceHistoryRepository(createAdviceHistoryRepository("simulation", undefined, request().simulationId!));
  const result = await run();
  assert.equal(result.status, "ready");
  assert.equal(result.advice?.ingredients.find(i => i.ingredientSkuId === "BEEF")?.demand.quantity, 25);
  assert.equal(result.advice?.ingredients.find(i => i.ingredientSkuId === "BEEF")?.shortage.quantity, 15);
  assert.equal(result.advice?.ingredients.find(i => i.ingredientSkuId === "POTATO")?.surplus.quantity, 10);
  assert.ok(result.messenger?.cards.some(card => card.kind === "shortage"));
  assert.equal(result.history?.origin.mode, "simulation");
  assert.equal((await repo.list()).length, 0);
  assert.equal(result.liveEnabled, false);
});
test("explicit History save uses original async repository and rejects cross-source promotion", async () => {
  const result = await run(); assert.ok(result.history);
  const repo = asAsyncAdviceHistoryRepository(createAdviceHistoryRepository("simulation", undefined, request().simulationId!));
  const { snapshot, adviceIds, origin } = result.history;
  const saved = await repo.create(snapshot, adviceIds[0], "2026-11-24T12:00:00+07:00", null, origin);
  assert.equal(saved.forecastRunId, request().runId);
  await repo.create(snapshot, adviceIds[0], "2026-11-24T12:00:01+07:00", null, origin);
  assert.equal((await repo.list()).length, 1);
  const demo = asAsyncAdviceHistoryRepository(createAdviceHistoryRepository("demo"));
  await assert.rejects(demo.create(snapshot, adviceIds[0], "2026-11-24T12:00:00+07:00", null, origin), /origin/);
});
test("no session or auth outage prevents both source reads and Python", async () => {
  for (const getUser of [async () => ({ data: { user: null }, error: null }), async () => { throw Error("outage"); }]) {
    let calls = 0;
    const result = await runLiveForecastPipeline({ auth: { getUser }, request: request(), today: "2026-11-24", analysisId: "test", generatedAt: "2026-11-24T12:00:00Z", locale: "en", prepare: async () => { calls++; return sources(); }, predict: async () => { calls++; return output(); } });
    assert.equal(calls, 0); assert.equal(result.forecast, null);
  }
});
test("missing verified schema/context evidence remains blocked", async () => {
  const s = sources(); s.inference.input = null; s.inference.blockers = ["TRUSTED_SCHEMA_AND_SEMANTICS_EVIDENCE_MISSING"];
  const result = await run(s, request(), async () => { throw Error("must not predict"); });
  assert.equal(result.status, "blocked"); assert.equal(result.messenger, null);
});
test("Live refuses fixture sources, future as-of, and mismatched simulation namespaces", async () => {
  for (const mutation of ["fixture-live", "future-live", "namespace"]) {
    const s = sources(), r = request();
    if (mutation !== "namespace") { r.mode = "live"; delete r.simulationId; s.mode = "live"; s.simulationId = null; }
    if (mutation === "future-live") { r.asOfDate = "2027-12-26"; r.historyStart = "2027-11-01"; }
    if (mutation === "namespace") s.simulationId = "another-run";
    const result = await run(s, r, async () => { throw Error("must not predict"); });
    assert.equal(result.status, "blocked"); assert.equal(result.forecast, null);
  }
});
test("prepared run/date/horizon/history scope must match the requested run", async () => {
  for (const patch of [{ runId: "other-run" }, { dataAsOfDate: "2026-11-15" }, { horizonWeeks: 2 as const }, { historyWeekly: [{ week_start: "2025-01-06", sku_id: "SKU-M-STEAK", target_qty: 1 }] }]) {
    const s = sources(); Object.assign(s.inference.input!, patch);
    assert.equal((await run(s, request(), async () => { throw Error("must not predict"); })).status, "blocked");
  }
});
test("exact 50 feature order and known-on audit are mandatory", async () => {
  for (const mutation of ["order", "count", "known-on"]) {
    const s = sources();
    if (mutation === "order") s.inference.input!.featureColumns = [...fixture.modelInfo.feature_columns].reverse();
    if (mutation === "count") s.inference.input!.featureColumns = fixture.modelInfo.feature_columns.slice(1);
    if (mutation === "known-on") s.inference.audit.contextKnownOnVerified = false;
    assert.equal((await run(s, request(), async () => { throw Error("must not predict"); })).status, "blocked");
  }
});
test("inventory as-of mismatch preserves forecast but blocks advice calculation", async () => {
  const s = sources(); s.advice!.inventory.asOfDate = "2026-11-15";
  const result = await run(s);
  assert.equal(result.status, "forecast_ready_advice_blocked");
  assert.ok(result.forecast); assert.equal(result.advice?.ingredients.length, 0);
  assert.ok(result.blockers.includes("AS_OF_MISMATCH"));
});
test("unknown PO never produces an exact reorder quantity", async () => {
  const s = sources(); s.advice!.pendingPurchaseOrders = {};
  const result = await run(s);
  assert.equal(result.advice?.ingredients.find(i => i.ingredientSkuId === "BEEF")?.pendingPurchaseOrder.status, "unknown");
  assert.equal(result.advice?.ingredients.find(i => i.ingredientSkuId === "BEEF")?.reorder.quantityBase, null);
  assert.ok(result.messenger?.cards.filter(c => c.kind === "reorder").every(c => c.certainty === "unavailable"));
});
test("missing BOM and unit mismatch cannot certify surplus or other-menu sufficiency", async () => {
  for (const mismatch of [false, true]) {
    const s = sources();
    if (mismatch) s.advice!.bom = s.advice!.bom.map((row, index) => index === 0 ? { ...row, unit: "g" } : row);
    else s.advice!.completeBomMenuSkuIds = [];
    const result = await run(s);
    assert.ok(result.advice?.ingredients.every(i => i.surplus.quantity === null));
    assert.ok(result.messenger?.cards.every(c => c.kind !== "surplus"));
  }
});
test("source/advice provenance cannot cross Live and Simulation", async () => {
  const s = sources(); s.advice!.inventory.sourceType = "model";
  const result = await run(s, request(), async () => { throw Error("must not predict"); });
  assert.equal(result.status, "blocked"); assert.equal(result.forecast, null);
});
test("missing advice sources does not relabel or replace a valid model result", async () => {
  const s = sources(); s.advice = null;
  const result = await run(s);
  assert.equal(result.status, "forecast_ready_advice_blocked"); assert.equal(result.forecast?.forecasts.length, 2);
  assert.equal(result.advice, null); assert.equal(result.history, null);
});
test("source/Python failures return safe explicit errors without fallback or raw messages", async () => {
  const result = await run(sources(), request(), async () => { throw Error("private-raw-record"); });
  assert.equal(result.status, "error"); assert.ok(result.blockers.includes("PYTHON_INFERENCE_FAILED"));
  assert.equal(JSON.stringify(result).includes("private-raw-record"), false);
});
test("mock post-training Live bundle retains model/Supabase origin and uses isolated memory History", async () => {
  const s = sources(), r = request(); r.mode = "live"; delete r.simulationId;
  s.mode = "live"; s.simulationId = null; s.dataSource = "supabase";
  s.advice!.dataSource = "supabase"; s.advice!.inventory.sourceType = "model";
  Object.assign(r, { asOfDate: "2027-12-26", historyStart: "2027-11-01" });
  s.inference.audit.modelTrainingThrough = "2027-05-23";
  s.inference.input!.dataAsOfDate = r.asOfDate;
  s.inference.input!.historyWeekly = s.inference.input!.historyWeekly.map((row, index) => ({ ...row, week_start: addDays("2027-12-20", -(index % 8) * 7) }));
  s.inference.input!.contextTables.menu = s.inference.input!.contextTables.menu.map(row => ({ ...row, known_on: "2027-01-01" }));
  s.inference.input!.dataPreparation = { mode: "live", dataSource: "supabase", quantityMeaning: "team-confirmed-net-nonnegative", rulesReference: "TEST ONLY", dataAvailabilityDate: "2027-12-26", trainingDataThrough: "2027-05-23", trainingReference: "TEST ONLY", contextReference: "TEST ONLY", knownOnColumns: { menu: "known_on", promotion: "known_on", promotion_items: "known_on", promotion_archive: "known_on", promo_archive_items: "known_on", festival_calendar: "known_on" } };
  s.advice!.inventory.asOfDate = r.asOfDate;
  s.advice!.inventory.items = s.advice!.inventory.items.map(row => ({ ...row, date: r.asOfDate }));
  const afterTraining = output(); afterTraining.origin = "validated_live";
  Object.assign(afterTraining.manifest, { stock_as_of_date: r.asOfDate, last_observed_week: "2027-12-20", first_forecast_week: "2027-12-27", forecast_end_date: "2028-01-02" });
  afterTraining.csv = afterTraining.csv.replaceAll("2026-11-23", "2027-12-27");
  const result = await runLiveForecastPipeline({ auth, request: r, today: "2027-12-27", analysisId: "test-post-training-only", generatedAt: "2027-12-27T12:00:00+07:00", locale: "en", prepare: async () => s, predict: async () => afterTraining });
  assert.equal(result.status, "ready"); assert.ok(result.history);
  assert.equal(result.forecast?.run.sourceType, "model"); assert.equal(result.messenger?.demo, false);
  const repo = asAsyncAdviceHistoryRepository(createAdviceHistoryRepository("live"));
  assert.equal((await repo.list()).length, 0);
  const saved = await repo.create(result.history.snapshot, result.history.adviceIds[0], "2027-12-27T12:00:00+07:00", null, result.history.origin);
  assert.equal(saved.mode, "live"); assert.equal(result.liveEnabled, false);
});
test("training cutoff and future observed history stay blocked in the full pipeline", async () => {
  for (const futureHistory of [false, true]) {
    const s = sources(), r = request(); r.mode = "live"; delete r.simulationId;
    s.mode = "live"; s.simulationId = null; s.dataSource = "supabase";
    s.advice!.dataSource = "supabase"; s.advice!.inventory.sourceType = "model";
    if (futureHistory) s.inference.input!.historyWeekly.push({ week_start: "2026-11-23", sku_id: "SKU-M-STEAK", target_qty: 1 });
    else s.inference.audit.modelTrainingThrough = "2027-05-23";
    const result = await run(s, r, async () => { throw Error("must not execute"); });
    assert.equal(result.status, "blocked"); assert.equal(result.forecast, null);
  }
});

function inspectionClient(options: { unauthenticated?: boolean; denied?: string; empty?: string } = {}) {
  const calls: { table: string; kind: string }[] = [];
  const client = { auth: { async getUser() { return { data: { user: options.unauthenticated ? null : { id: "test-user" } }, error: null }; } },
    from(table: string) { return { select() {
      let ascending = true;
      const query = { limit(n: number) { assert.equal(n, 1); calls.push({ table, kind: "limit" }); return query; }, abortSignal() { return query; },
        order(_column: string, order: { ascending: boolean }) { ascending = order.ascending; return query; },
        range(start: number, end: number) { assert.equal(start, 0); assert.equal(end, 0); calls.push({ table, kind: "range" }); return query; },
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          const mapping = knownMappings[table as keyof typeof knownMappings];
          const row = { ...Object.fromEntries(Object.values(mapping ?? { id: "id" }).map(column => [column, "test-value"])), Order_DateTime: ascending ? "2025-01-01" : "2027-12-31", Date: ascending ? "2025-01-01" : "2027-12-31", private_value: "DO_NOT_RETURN_RAW_VALUE" };
          return Promise.resolve({ data: options.denied === table ? null : options.empty === table ? [] : [row], status: options.denied === table ? 403 : 206, error: options.denied === table ? { code: "42501" } : null, count: options.empty === table ? 0 : 1 }).then(resolve, reject);
        },
      }; return query;
    } }; },
  };
  return { client: client as unknown as ReadClient & { auth: typeof client.auth }, calls };
}
test("authenticated preflight samples all eight tables but never infers PK, RLS or readiness", async () => {
  const { client, calls } = inspectionClient();
  const result = await inspectLiveForecastPreflight({ client, request: { ...request(), mode: "live", simulationId: undefined }, today: "2026-11-24" });
  assert.equal(result.status, "blocked"); assert.equal(result.forecastReady, false);
  assert.equal(result.inspection?.access.reports.length, 8);
  assert.ok(result.inspection?.access.reports.every(r => r.status === "success" && !r.constraintsVerified && !r.rlsVerified));
  assert.equal(calls.length, 12); assert.equal(result.inferenceExecuted, false);
  assert.equal("futureRecordsPresent" in result && result.futureRecordsPresent, true);
  assert.equal(JSON.stringify(result).includes("DO_NOT_RETURN_RAW_VALUE"), false);
});
test("preflight separates missing Session, permission denied and empty RLS-visible datasets", async () => {
  const missing = inspectionClient({ unauthenticated: true });
  assert.equal((await inspectLiveForecastPreflight({ client: missing.client, request: request(), today: "2026-11-24" })).status, "authentication_required");
  assert.equal(missing.calls.length, 0);
  const { client } = inspectionClient({ denied: "POS", empty: "SKU" });
  const result = await inspectLiveForecastPreflight({ client, request: request(), today: "2026-11-24" });
  assert.ok(result.blockers.includes("READ_POS_PERMISSION_DENIED"));
  assert.ok(result.blockers.includes("READ_SKU_EMPTY_DATASET"));
});
test("preflight future Live requests fail before any database SELECT", async () => {
  const { client, calls } = inspectionClient();
  const result = await inspectLiveForecastPreflight({ client, request: { mode: "live", asOfDate: "2027-12-26", historyStart: "2027-11-01" }, today: "2026-11-24" });
  assert.equal(result.status, "invalid_request"); assert.equal(calls.length, 0);
});
test("actual eight-week recursive output feeds existing ingredient engine without changing quantities", { skip: !process.env.STOCKSOPHIE_OFFLINE_RESULT }, async () => {
  const file = process.env.STOCKSOPHIE_OFFLINE_RESULT!;
  const value: LocalV4Output = JSON.parse(readFileSync(file, "utf8"));
  value.csv = readFileSync(resolve(dirname(file), "forecast_future_weekly.csv"), "utf8");
  const s = sources(), r = request();
  Object.assign(r, { runId: value.runId, asOfDate: value.manifest.stock_as_of_date, historyStart: addDays(value.manifest.stock_as_of_date, -55), horizonWeeks: 8 });
  const ids = Object.keys(value.skuCatalog);
  Object.assign(s.inference.input!, { runId: r.runId, dataAsOfDate: r.asOfDate, horizonWeeks: 8, historyWeekly: ids.flatMap(sku => Array.from({ length: 8 }, (_, lag) => ({ week_start: addDays(r.asOfDate, -6 - lag * 7), sku_id: sku, target_qty: 1 }))) });
  s.inference.input!.contextTables.menu = ids.map(sku_id => ({ sku_id }));
  // Explicit TEST-ONLY inventory/BOM: validates contract arithmetic, not real stock.
  s.advice!.menus = ids.map(menuSkuId => ({ menuSkuId, name: "TEST ONLY" })); s.advice!.completeBomMenuSkuIds = ids;
  s.advice!.bom = ids.map(menuSkuId => ({ menuSkuId, ingredientSkuId: "BEEF", quantity: 0.1, unit: "kg", unitCost: null, extendedCost: null }));
  s.advice!.inventory.asOfDate = r.asOfDate; s.advice!.inventory.items = s.advice!.inventory.items.map(row => ({ ...row, date: r.asOfDate }));
  const result = await run(s, r, async () => value);
  assert.equal(result.forecast?.forecasts.length, 344);
  const total = result.forecast!.forecasts.reduce((sum, point) => sum + point.forecastQuantity, 0);
  assert.ok(Math.abs(result.advice!.ingredients.find(row => row.ingredientSkuId === "BEEF")!.demand.quantity! - total * 0.1) < 1e-8);
  assert.equal("sourceLabel" in result && result.sourceLabel, "SIMULATION");
});
