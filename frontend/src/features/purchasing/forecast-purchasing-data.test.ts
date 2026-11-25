import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { prepareReferenceSimulation } from "../sophie-ai-experiment/referenceSimulation";
import { forecastPurchaseRows } from "./forecast-purchasing-data";

function result() {
  const directory = resolve("../backend/runs/simulation-e2e-8w");
  return prepareReferenceSimulation({
    ...JSON.parse(readFileSync(resolve(directory, "inference_report.json"), "utf8")),
    csv: readFileSync(resolve(directory, "forecast_future_weekly.csv"), "utf8"),
  }, 8, "simulation-e2e-8w", "2026-11-26T00:00:00Z");
}

test("purchasing preserves actual model ingredient demand, stock, shortages and unknown orders", () => {
  const source = result();
  assert.ok(source.advice);
  const rows = forecastPurchaseRows(source);
  assert.equal(rows.length, 57);
  assert.ok(rows.some(row => (row.shortage.quantity ?? 0) > 0));
  rows.forEach((row, index) => {
    const { orderQuantity, ...ingredient } = row;
    assert.deepEqual(ingredient, source.advice!.ingredients[index]);
    assert.equal(orderQuantity, null);
  });
});

test("missing or mismatched forecast advice never falls back to sample data", () => {
  assert.deepEqual(forecastPurchaseRows(null), []);
  const source = result();
  assert.ok(source.advice);
  source.advice.forecastRunId = "different-run";
  assert.deepEqual(forecastPurchaseRows(source), []);
  source.advice.forecastRunId = source.forecast.run.runId;
  source.advice.asOfDate = "2000-01-01";
  assert.deepEqual(forecastPurchaseRows(source), []);
  source.advice = null;
  assert.deepEqual(forecastPurchaseRows(source), []);
});

test("only complete verified reorder calculations supply order quantities", () => {
  const source = result();
  assert.ok(source.advice);
  const ingredient = source.advice.ingredients.find(row => row.demand.status === "exact")!;
  ingredient.pendingPurchaseOrder = { status: "known", quantityBase: 0, availableBy: null };
  ingredient.reorder.status = "calculated";
  ingredient.reorder.quantityBase = 42;
  assert.equal(forecastPurchaseRows(source).find(row => row.ingredientSkuId === ingredient.ingredientSkuId)!.orderQuantity, 42);
  source.advice.completeDemand = false;
  assert.equal(forecastPurchaseRows(source).find(row => row.ingredientSkuId === ingredient.ingredientSkuId)!.orderQuantity, null);
});

