import { test } from "node:test";
import assert from "node:assert/strict";
import { artifactTrainingDataThrough, buildColabModelInput, requiredColabHistoryStart } from "./colabPreparationBridge";
import { validatePreparationRequest } from "./authenticatedForecastPreparation";
import { executeAuthenticatedLocalV4, localV4ModelVersion } from "./localV4Inference";
import { addDays } from "./supabaseDataAdapter";
import type { ForecastV4ModelInput } from "./forecastV4Model";

const context = (): ForecastV4ModelInput["contextTables"] => ({ menu: [{ sku_id: "SKU-M-A" }], promotion: [{ promotion_id: "P1", start_date: "2027-01-06", end_date: "2028-01-01" }], promotion_archive: [], promotion_items: [], promo_archive_items: [], festival_calendar: [] });
function args() {
  return { preparation: { validation: { forecastSourcesReady: true }, modelInputDraft: { dataAsOfDate: "2027-12-26", historyWeekly: Array.from({ length: 60 }, (_, lag) => ({ week_start: addDays("2027-12-20", -7 * lag), sku_id: "SKU-M-A", target_qty: 1 })) } }, runId: "colab-bridge-test", horizonWeeks: 1 as const, mode: "simulation" as "live" | "simulation", context: context(), evidence: null as ForecastV4ModelInput["dataPreparation"] | null };
}
test("artifact cutoff is derived from the approved holdout and cannot be invented", () => {
  assert.equal(artifactTrainingDataThrough, "2027-05-23");
});
test("context-dependent history request may exceed eight weeks without silent expansion", () => {
  const scoped = validatePreparationRequest({ mode: "simulation", simulationId: "test", asOfDate: "2027-12-26", historyStart: "2026-11-02" }, "2026-11-24");
  assert.equal(scoped.asOfDate, "2027-12-26");
  assert.equal(requiredColabHistoryStart(context(), "2027-12-26", 1), "2026-12-07");
});
test("existing Phase 5B draft becomes the existing 50-feature input contract", () => {
  const result = buildColabModelInput(args());
  assert.ok(result.input); assert.equal(result.input.modelVersion, localV4ModelVersion);
  assert.equal(result.input.featureColumns.length, 50);
  assert.equal(result.input.historyWeekly.length, 60);
});
test("missing extended history produces a blocker rather than filled targets", () => {
  const options = args(); options.preparation.modelInputDraft.historyWeekly = options.preparation.modelInputDraft.historyWeekly.slice(0, 8);
  const result = buildColabModelInput(options);
  assert.equal(result.input, null); assert.ok(result.blockers.includes("CONTEXT_DEPENDENT_HISTORY_INCOMPLETE"));
});
test("missing actual context and unvalidated Phase 5B data never fall back", () => {
  const options = args(); options.preparation.validation.forecastSourcesReady = false;
  assert.equal(buildColabModelInput(options).input, null);
  assert.equal(buildColabModelInput({ ...args(), context: null }).input, null);
});
test("Live requires net rules, known-on, data availability and artifact period", () => {
  const options = args(); options.mode = "live";
  const result = buildColabModelInput(options);
  assert.equal(result.input, null);
  assert.ok(result.blockers.includes("LIVE_CANCEL_REFUND_NET_RULES_NOT_VERIFIED"));
  assert.ok(result.blockers.some(code => code.startsWith("CONTEXT_KNOWN_ON_NOT_VERIFIED")));
});
test("later-known context rows excluded explicitly from model input", () => {
  const options = args(); options.mode = "live";
  for (const rows of Object.values(options.context)) for (const row of rows) row.known_on = "2027-01-01";
  options.context.promotion = [{ ...options.context.promotion[0], known_on: "2027-12-27" }];
  options.evidence = { mode: "live", dataSource: "supabase", quantityMeaning: "team-confirmed-net-nonnegative", rulesReference: "TEST ONLY", dataAvailabilityDate: "2027-12-26", trainingDataThrough: "2027-05-23", trainingReference: "TEST ONLY", contextReference: "TEST ONLY", knownOnColumns: Object.fromEntries(Object.keys(options.context).map(key => [key, "known_on"])) };
  const result = buildColabModelInput(options);
  assert.ok(result.input); assert.equal(result.input.contextTables.promotion.length, 0);
  assert.equal(result.contextExclusions.promotion, 1);
  assert.equal(options.context.promotion.length, 1);
});
test("the 2026 Live gate cannot be bypassed by lying about the trained-through date", async () => {
  const options = args(); const input = buildColabModelInput(options).input!;
  input.dataAsOfDate = "2026-11-22";
  const result = await executeAuthenticatedLocalV4({ auth: { async getUser() { return { data: { user: { id: "test" } }, error: null }; } }, mode: "live", today: "2026-11-24", prepare: async () => ({ input, blockers: [], audit: { contextKnownOnVerified: true, featureBuilderParityVerified: true, categoricalAndNaNHandlingVerified: true, runtimeVersionsPinned: true, modelTrainingThrough: "2026-01-01", modelTrainingCutoffReference: "TEST ONLY" } }), predict: async () => { throw Error("must not execute"); } });
  assert.equal(result.status, "blocked");
  if (result.status === "blocked") assert.ok(result.blockers.includes("ARTIFACT_TRAINING_PERIOD_NOT_VALID_FOR_ASOF"));
});
