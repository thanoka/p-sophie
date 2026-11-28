import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { adaptLocalV4Output, executeAuthenticatedLocalV4, localV4ModelVersion, type LocalV4Output, type TrustedV4Preparation } from "./localV4Inference";
import { predictWithLocalPython } from "../../lib/v4-python-process";
import fixture from "./forecastV4Fixture.json";
import { addDays } from "./supabaseDataAdapter";

function preparation(): TrustedV4Preparation {
  return { blockers: [], audit: { contextKnownOnVerified: true, featureBuilderParityVerified: true, categoricalAndNaNHandlingVerified: true, runtimeVersionsPinned: true }, input: {
    runId: "unit-test-only", modelVersion: localV4ModelVersion, dataAsOfDate: "2026-11-22", horizonWeeks: 1,
    featureColumns: fixture.modelInfo.feature_columns,
    historyWeekly: Array.from({ length: 8 }, (_, lag) => ({ week_start: addDays("2026-11-16", -7 * lag), sku_id: "SKU-M-TEST", target_qty: 1 })),
    contextTables: { menu: [{ sku_id: "SKU-M-TEST" }], promotion: [], promotion_items: [], promotion_archive: [], promo_archive_items: [], festival_calendar: [] },
  } };
}
function output(origin: LocalV4Output["origin"] = "historical_simulation"): LocalV4Output {
  return { execution: "local_lightgbm_v4", origin, runId: "unit-test-only", modelVersion: localV4ModelVersion, modelTrainingPerformed: false,
    manifest: { model_variant: "Log_L2", model_artifact_version: localV4ModelVersion, target_transform: "log1p", forecast_method: "Recursive multi-week forecast", forecast_weeks: 1, stock_as_of_date: "2026-11-22", last_observed_week: "2026-11-16", first_forecast_week: "2026-11-23", forecast_end_date: "2026-11-29" },
    skuCatalog: { "SKU-M-TEST": { unit: "units" } }, rowCount: 1,
    csv: "week_start,menu_id,horizon_wk,forecast_qty\n2026-11-23,SKU-M-TEST,1,12.345\n",
  };
}
const expected = { runId: "unit-test-only", dataAsOfDate: "2026-11-22", horizonWeeks: 1, origin: "historical_simulation" as const };
const auth = { async getUser() { return { data: { user: { id: "test-authenticated-user" } }, error: null }; } };

test("reuses Forecast V4 contract and explicitly isolates simulation", () => {
  const result = adaptLocalV4Output(output(), expected);
  assert.equal(result.origin, "historical_simulation");
  assert.equal(result.forecast.run.sourceType, "demo");
  assert.equal(result.forecast.forecasts[0].forecastQuantity, 12.345);
});
test("refuses source/model/run/as-of/horizon provenance mismatches", () => {
  for (const patch of [{ origin: "validated_live" }, { modelVersion: "other" }, { runId: "other" }, { modelTrainingPerformed: true }, { rowCount: 2 }]) {
    assert.throws(() => adaptLocalV4Output({ ...output(), ...patch } as LocalV4Output, expected));
  }
  assert.throws(() => adaptLocalV4Output(output(), { ...expected, dataAsOfDate: "2026-11-15" }));
  assert.throws(() => adaptLocalV4Output(output(), { ...expected, horizonWeeks: 2 }));
});
test("refuses malformed model quantities", () => {
  assert.throws(() => adaptLocalV4Output({ ...output(), csv: output().csv.replace("12.345", "NaN") }, expected));
});
test("server getUser verification precedes preparation and prediction", async () => {
  let calls = 0;
  const result = await executeAuthenticatedLocalV4({ auth: { async getUser() { return { data: { user: null }, error: null }; } }, mode: "live", today: "2026-11-24", prepare: async () => { calls++; return preparation(); }, predict: async () => { calls++; return output(); } });
  assert.equal(result.status, "authentication_required"); assert.equal(calls, 0);
});
test("auth failure never falls back to demo", async () => {
  const result = await executeAuthenticatedLocalV4({ auth: { async getUser() { throw Error("unavailable"); } }, mode: "live", today: "2026-11-24", prepare: async () => preparation(), predict: async () => { throw Error("must not execute"); } });
  assert.equal(result.status, "auth_error");
});
test("missing trusted schema or known-on evidence blocks Python", async () => {
  for (const prepared of [{ ...preparation(), input: null, blockers: ["SCHEMA_MISSING"] }, { ...preparation(), audit: { ...preparation().audit, contextKnownOnVerified: false } }]) {
    const result = await executeAuthenticatedLocalV4({ auth, mode: "live", today: "2026-11-24", prepare: async () => prepared, predict: async () => { throw Error("must not execute"); } });
    assert.equal(result.status, "blocked");
  }
});
test("validated server-owned preparation runs without overwriting source", async () => {
  const result = await executeAuthenticatedLocalV4({ auth, mode: "simulation", today: "2026-11-24", prepare: async () => preparation(), predict: async (_input, origin) => output(origin) });
  assert.equal(result.status, "ready");
  if (result.status === "ready") assert.equal(result.origin, "historical_simulation");
});
test("future or insufficient history cannot enter live prediction", async () => {
  for (const patch of [{ dataAsOfDate: "2027-12-26" }, { historyWeekly: [] }, { featureColumns: [...fixture.modelInfo.feature_columns].reverse() }]) {
    const prepared = preparation(); Object.assign(prepared.input!, patch);
    const result = await executeAuthenticatedLocalV4({ auth, mode: "live", today: "2026-11-24", prepare: async () => prepared, predict: async () => { throw Error("must not execute"); } });
    assert.equal(result.status, "blocked");
  }
});
test("live additionally requires verified model training cutoff before as-of", async () => {
  for (const cutoff of [undefined, "2027-05-23", "2026-02-30"]) {
    const prepared = preparation(); prepared.audit.modelTrainingThrough = cutoff;
    prepared.audit.modelTrainingCutoffReference = "TEST ONLY";
    const result = await executeAuthenticatedLocalV4({ auth, mode: "live", today: "2026-11-24", prepare: async () => prepared, predict: async () => { throw Error("must not execute"); } });
    assert.equal(result.status, "blocked");
    if (result.status === "blocked") assert.ok(result.blockers.includes("MODEL_TRAINING_CUTOFF_NOT_VERIFIED_ASOF"));
  }
});
test("mock post-training Live input stays model source, never converted into simulation", async () => {
  const prepared = preparation();
  prepared.audit.modelTrainingThrough = "2027-05-23"; prepared.audit.modelTrainingCutoffReference = "TEST ONLY";
  prepared.input!.dataAsOfDate = "2027-12-26";
  prepared.input!.historyWeekly = prepared.input!.historyWeekly.map((row, index) => ({ ...row, week_start: addDays("2027-12-20", -7 * index) }));
  prepared.input!.contextTables.menu = [{ sku_id: "SKU-M-TEST", known_on: "2027-01-01" }];
  prepared.input!.dataPreparation = { mode: "live", dataSource: "supabase", quantityMeaning: "team-confirmed-net-nonnegative", rulesReference: "TEST ONLY", dataAvailabilityDate: "2027-12-26", trainingDataThrough: "2027-05-23", trainingReference: "TEST ONLY", contextReference: "TEST ONLY", knownOnColumns: { menu: "known_on", promotion: "known_on", promotion_items: "known_on", promotion_archive: "known_on", promo_archive_items: "known_on", festival_calendar: "known_on" } };
  const afterTraining = output("validated_live");
  Object.assign(afterTraining.manifest, { stock_as_of_date: "2027-12-26", last_observed_week: "2027-12-20", first_forecast_week: "2027-12-27", forecast_end_date: "2028-01-02" });
  afterTraining.csv = afterTraining.csv.replace("2026-11-23", "2027-12-27");
  const result = await executeAuthenticatedLocalV4({ auth, mode: "live", today: "2027-12-27", prepare: async () => prepared, predict: async () => afterTraining });
  assert.equal(result.status, "ready");
  if (result.status === "ready") assert.equal(result.forecast.run.sourceType, "model");
});
test("missing local Python returns explicit runtime error", async () => {
  const original = process.env.STOCKSOPHIE_PYTHON;
  process.env.STOCKSOPHIE_PYTHON = resolve("node_modules/.cache/phase6-no-runtime/python-missing.exe");
  try { await assert.rejects(predictWithLocalPython(preparation().input!, "historical_simulation"), /LOCAL_PYTHON_RUNTIME_UNAVAILABLE|LOCAL_INFERENCE_INPUT_FAILED/); }
  finally { if (original === undefined) delete process.env.STOCKSOPHIE_PYTHON; else process.env.STOCKSOPHIE_PYTHON = original; }
});
test("oversized inputs rejected before starting Python", async () => {
  await assert.rejects(predictWithLocalPython({ ...preparation().input!, runId: "x".repeat(2_000_001) }, "historical_simulation"), /BOUNDED_MODEL_INPUT_REQUIRED/);
});
test("actual offline Python result adapts all model rows", { skip: !process.env.STOCKSOPHIE_OFFLINE_RESULT }, () => {
  const value: LocalV4Output = JSON.parse(readFileSync(process.env.STOCKSOPHIE_OFFLINE_RESULT!, "utf8").replace(/^\uFEFF/, ""));
  value.csv ??= readFileSync(resolve(dirname(process.env.STOCKSOPHIE_OFFLINE_RESULT!), "forecast_future_weekly.csv"), "utf8");
  const result = adaptLocalV4Output(value, { runId: value.runId, dataAsOfDate: value.manifest.stock_as_of_date, horizonWeeks: 8, origin: "historical_simulation" });
  assert.equal(result.forecast.forecasts.length, 344);
  assert.equal(result.forecast.run.sourceType, "demo");
});
