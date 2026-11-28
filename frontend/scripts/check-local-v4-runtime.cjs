// Optional real Node -> Python -> existing Forecast contract integration check.
// Run check-phase6.cjs and backend/scripts/export-reference-input.py first.
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");
const root = resolve(__dirname, "..");
process.chdir(root); // The Next server/process bridge resolves paths from frontend/.
const cache = resolve(root, "node_modules/.cache/phase6-tests");
const { predictWithLocalPython } = require(resolve(cache, "lib/v4-python-process.js"));
const { adaptLocalV4Output } = require(resolve(cache, "features/sophie-ai-experiment/localV4Inference.js"));
async function main() {
  const input = JSON.parse(readFileSync(resolve(root, "../backend/runs/reference-input.json"), "utf8"));
  const origin = "historical_simulation";
  const result = await predictWithLocalPython(input, origin);
  const adapted = adaptLocalV4Output(result, { ...input, origin });
  const report = JSON.parse(readFileSync(resolve(root, "../backend/runs/reference-8w/inference_report.json"), "utf8"));
  assert.equal(report.parity.passed, true);
  assert.equal(report.parity.maxAbsoluteError, 0);
  const reference = readFileSync(resolve(root, "../backend/runs/reference-8w/forecast_future_weekly.csv"), "utf8").trim().split(/\r?\n/).slice(1).map(line => line.split(","));
  const expected = new Map(reference.filter(row => row[2] === "1").map(row => [row[1], Number(row[3])]));
  assert.equal(adapted.forecast.forecasts.length, expected.size);
  for (const row of adapted.forecast.forecasts) assert.equal(row.forecastQuantity, expected.get(row.menuSkuId));
  assert.equal(adapted.forecast.run.sourceType, "demo");
  console.log(JSON.stringify({ passed: true, execution: result.execution, origin, transport: "Node child process stdin/stdout", rows: expected.size, matchesParityVerifiedReference: true, mainUIChanged: false }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
