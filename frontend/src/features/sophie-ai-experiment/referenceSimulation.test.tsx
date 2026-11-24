import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { prepareReferenceSimulation, handleReferenceSimulation, answerSimulationQuestion, type ReferenceSimulationOutput } from "./referenceSimulation";
import { SimulationResultsView } from "./SimulationForecastPanel";
import { adaptAdviceForMessenger } from "./adviceMessengerAdapter";
import type { IngredientAdvice } from "./suggestAdviceContract";

const directory = resolve("../backend/runs/simulation-e2e-8w");
function output(): ReferenceSimulationOutput {
  return { ...JSON.parse(readFileSync(resolve(directory, "inference_report.json"), "utf8")), csv: readFileSync(resolve(directory, "forecast_future_weekly.csv"), "utf8") };
}
const run = () => prepareReferenceSimulation(output(), 8, "simulation-e2e-8w", "2026-11-24T12:00:00Z");
const auth = { async getUser() { return { data: { user: { id: "TEST-USER" } }, error: null }; } };

test("actual Python 8-week/43-menu output feeds advice without changing model quantities", () => {
  const result = run();
  assert.equal(result.mode, "simulation"); assert.equal(result.liveEnabled, false);
  assert.equal(result.forecast.forecasts.length, 344); assert.equal(result.forecast.run.horizonWeeks, 8);
  assert.equal(new Set(result.forecast.forecasts.map(row => row.menuSkuId)).size, 43);
  assert.ok(result.advice, result.blockers.join(",")); assert.equal(result.advice.completeDemand, true);
  assert.equal(result.advice.ingredients.length, 57);
  for (const ingredient of result.advice.ingredients) {
    const expected = ingredient.demand.contributions.reduce((sum, part) => sum + part.forecastQuantity * part.bomQuantity, 0);
    assert.ok(Math.abs(expected - ingredient.demand.quantity!) < 1e-7);
    assert.deepEqual(ingredient.pendingPurchaseOrder, { status: "unknown", quantityBase: null });
    assert.equal(ingredient.reorder.quantityBase, null); assert.equal(ingredient.reorder.netShortage, null);
  }
  assert.ok(result.advice.ingredients.some(row => row.shortage.quantity! > 0));
  assert.ok(result.advice.ingredients.some(row => row.surplus.quantity! > 0));
  assert.equal(result.parity.comparedWeeks, 4); assert.equal(result.parity.comparedRows, 172);
  assert.equal(result.parity.uncomparedLocalWeeks, 4); assert.equal(result.parity.maxAbsoluteError, 0);
});

test("simulation keeps unit alias stock quantities and does not invent pack or PO availability", () => {
  const source = output(), before = structuredClone(source.simulationSources);
  const result = prepareReferenceSimulation(source, 8, source.runId, "2026-11-24T12:00:00Z");
  assert.ok(result.advice);
  for (const raw of source.simulationSources.inventory) {
    const item: IngredientAdvice = result.advice.ingredients.find(row => row.ingredientSkuId === raw.ingredientSkuId)!;
    assert.equal(item.availableStock, raw.closingStock);
    if (raw.baseUnit === "piece") assert.equal(item.baseUnit, "pcs");
  }
  assert.deepEqual(source.simulationSources, before);
});

test("missing BOM, missing snapshot and unit mismatch retain existing advice guards", () => {
  for (const scenario of ["bom", "snapshot", "unit"] as const) {
    const value = output();
    if (scenario === "bom") value.simulationSources.bom = value.simulationSources.bom.filter(row => row.menuSkuId !== value.simulationSources.menus[0].menuSkuId);
    if (scenario === "snapshot") value.simulationSources.inventory = value.simulationSources.inventory.slice(1);
    if (scenario === "unit") value.simulationSources.bom[0].unit = "unverified-pack";
    const result = prepareReferenceSimulation(value, 8, value.runId, "2026-11-24T12:00:00Z");
    assert.equal(result.forecast.forecasts.length, 344); assert.notEqual(result.status, "ready");
    assert.ok(result.advice);
    assert.ok(result.advice.ingredients.every(row => row.reorder.quantityBase === null));
    assert.ok(result.advice.ingredients.every(row => row.surplus.quantity === null));
  }
});

test("invalid archive or duplicate snapshot blocks advice without substituting Demo sources", () => {
  for (const scenario of ["hash", "duplicate", "date"] as const) {
    const value = output();
    if (scenario === "hash") value.simulationSources.archiveSHA256 = "bad";
    if (scenario === "duplicate") value.simulationSources.inventory.push(value.simulationSources.inventory[0]);
    if (scenario === "date") value.simulationSources.asOfDate = "2026-11-22";
    const result = prepareReferenceSimulation(value, 8, value.runId, "2026-11-24T12:00:00Z");
    assert.equal(result.status, "forecast_ready_advice_blocked"); assert.equal(result.advice, null);
    assert.equal(result.forecast.forecasts.length, 344);
  }
});

test("model origin, run, horizon and parity mismatches are rejected", () => {
  for (const patch of [{ origin: "validated_live" }, { runId: "other" }, { rowCount: 343 }, { parity: { passed: false } }]) {
    const value = Object.assign(output(), patch) as ReferenceSimulationOutput;
    assert.throws(() => prepareReferenceSimulation(value, 8, "simulation-e2e-8w", "2026-11-24T12:00:00Z"));
  }
});

test("API denies unauthenticated/errors before calling Python, with no cached result", async () => {
  for (const getUser of [async () => ({ data: { user: null }, error: null }), async () => { throw Error("DO_NOT_ECHO"); }]) {
    let calls = 0;
    const response = await handleReferenceSimulation(new Request("http://localhost/api/forecast-data/simulation/", { method: "POST", body: '{"weeks":8}' }), { auth: { getUser }, predict: async () => { calls++; return output(); } });
    assert.ok([401, 503].includes(response.status)); assert.equal(calls, 0);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.doesNotMatch(await response.text(), /DO_NOT_ECHO|forecastQuantity/);
  }
});

test("API accepts only a bounded Simulation horizon, never live flags or arbitrary input", async () => {
  for (const body of [{ weeks: 0 }, { weeks: 9 }, { weeks: "8" }, { weeks: 8, mode: "live" }, { weeks: 8, path: "anything" }]) {
    let calls = 0;
    const response = await handleReferenceSimulation(new Request("http://localhost/api/forecast-data/simulation/", { method: "POST", body: JSON.stringify(body) }), { auth, predict: async () => { calls++; return output(); } });
    assert.equal(response.status, 400); assert.equal(calls, 0);
  }
});

test("API authenticated success reuses real output and failure returns a safe explicit error", async () => {
  const request = () => new Request("http://localhost/api/forecast-data/simulation/", { method: "POST", body: '{"weeks":8}' });
  const result = await handleReferenceSimulation(request(), { auth, predict: async (weeks, runId) => ({ ...output(), runId }) });
  assert.equal(result.status, 200); const payload = await result.json(); assert.equal(payload.mode, "simulation"); assert.equal(payload.forecast.forecasts.length, 344);
  const failed = await handleReferenceSimulation(request(), { auth, predict: async () => { throw Error("PRIVATE_PATH_AND_TOKEN"); } });
  assert.equal(failed.status, 503); assert.doesNotMatch(await failed.text(), /PRIVATE_PATH|forecastQuantity/);
});

test("Sophie uses engine quantities, preserves Unknown reorder and refuses unsupported data", () => {
  const result = run();
  const shortage = answerSimulationQuestion(result, "shortage", "en");
  const firstShortage = adaptAdviceForMessenger(result.advice!, "en").cards.find(row => row.kind === "shortage")!;
  assert.ok(shortage.lines.some(line => line.includes(firstShortage.title) && line.includes(firstShortage.message)));
  const forecast = answerSimulationQuestion(result, "forecast", "en");
  assert.match(forecast.lines.join(" "), /SIMULATION.*8 weeks.*43 menus.*344/);
  assert.equal(answerSimulationQuestion(result, "reorder", "en").available, false);
  assert.equal(answerSimulationQuestion(result, "Which menus sell best?", "en").available, false);
  assert.equal(answerSimulationQuestion(result, "promotion", "en").available, false);
  assert.equal(answerSimulationQuestion(null, "forecast", "th").available, false);
  const ids = adaptAdviceForMessenger(result.advice!, "en").cards.map(row => row.adviceId);
  assert.equal(new Set(ids).size, ids.length);
});

test("Forecast UI renders Simulation, all 344 quantities, guard cards and no Demo History save", () => {
  const html = renderToStaticMarkup(<SimulationResultsView result={run()} locale="en" />);
  assert.match(html, /SIMULATION/); assert.match(html, /344/); assert.match(html, /Unknown/);
  assert.match(html, /SIMULATION advice cards/); assert.doesNotMatch(html, /V4 DEMO advice cards|Save Viewed to Demo History/);
  assert.equal((html.match(/<tr>/g) ?? []).length, 345);
});
