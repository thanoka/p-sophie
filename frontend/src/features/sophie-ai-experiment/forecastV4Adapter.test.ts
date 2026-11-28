import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fixture from "./forecastV4Fixture.json";
import { ForecastV4Demo } from "./ForecastV4Demo";
import { adaptForecastFutureWeeklyCsv, type ForecastAdapterOptions } from "./forecastV4Adapter";
import { validateForecastInventoryAsOf } from "./forecastV4Contract";
import { loadForecastV4Demo } from "./forecastV4DemoData";
import { validateForecastV4ModelMetadata } from "./forecastV4Model";

const header = "week_start,menu_id,horizon_wk,forecast_qty";
const row = "2027-12-27,SKU-M-BG001,1,54.033";
const options: ForecastAdapterOptions = {
  runId: "test-run-v4", modelVersion: "Log_L2", dataAsOfDate: "2027-12-26",
  lastObservedWeek: "2027-12-20", firstForecastWeek: "2027-12-27", forecastEndDate: "2028-01-02",
  sourceType: "demo", skuCatalog: { "SKU-M-BG001": { unit: "units" } },
};
const csv = `${header}\n${row}`;
const datePlus = (date: string, days: number) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);

test("real source fixture: 43 source-menu SKUs x 4 weeks, exact quantities and run metadata", () => {
  const result = loadForecastV4Demo();
  assert.equal(result.forecasts.length, 172);
  assert.equal(new Set(result.forecasts.map(point => point.menuSkuId)).size, 43);
  assert.equal(result.run.horizonWeeks, 4);
  assert.equal(result.run.dataAsOfDate, fixture.manifest.stock_as_of_date);
  assert.equal(result.run.modelVersion, fixture.modelInfo.selected_variant);
  assert.equal(result.run.status, "historical_synthetic_demo");
  assert.equal(result.run.sourceType, "demo");
  assert.equal(result.run.fixtureLabel, "historical-synthetic-demo");
  assert.equal(result.forecasts.find(point => point.menuSkuId === "SKU-M-BG001")?.forecastQuantity, 54.033);
  assert.equal(result.forecasts[0].menuSkuId, "SKU-A-BC001");
  assert.ok(result.forecasts.every(point => point.workspaceMenuId === null && point.unit === "units"));
});

for (let horizon = 1; horizon <= 8; horizon++) {
  test(`complete ${horizon}-week run works with unordered rows`, () => {
    const rows = Array.from({ length: horizon }, (_, i) => `${datePlus(options.firstForecastWeek, i * 7)},SKU-M-BG001,${i + 1},${i + 0.25}`);
    const result = adaptForecastFutureWeeklyCsv(`${header}\n${rows.reverse().join("\n")}`, {
      ...options, forecastEndDate: datePlus(options.firstForecastWeek, horizon * 7 - 1),
    });
    assert.equal(result.run.horizonWeeks, horizon);
    assert.equal(result.forecasts[0].horizonWeek, 1);
    assert.equal(result.forecasts.at(-1)?.horizonWeek, horizon);
    assert.equal(result.forecasts.at(-1)?.weekEnd, datePlus(options.firstForecastWeek, horizon * 7 - 1));
  });
}

test("SKU mapping is explicit, complete, unique and validated against catalog", () => {
  assert.equal(adaptForecastFutureWeeklyCsv(csv, { ...options, skuMapping: { "SKU-M-BG001": "beef-burger" } }).forecasts[0].workspaceMenuId, "beef-burger");
  assert.throws(() => adaptForecastFutureWeeklyCsv(csv, { ...options, skuMapping: {} }), /Missing workspace SKU mapping/);
  assert.throws(() => adaptForecastFutureWeeklyCsv(csv, { ...options, skuMapping: { "SKU-M-BG001": " " } }), /nonempty/);
  assert.throws(() => adaptForecastFutureWeeklyCsv(csv, { ...options, skuMapping: { "SKU-M-BG001": "x", "SKU-M-UNKNOWN": "x" } }), /unique/);
  assert.throws(() => adaptForecastFutureWeeklyCsv(csv, { ...options, skuMapping: { "SKU-M-UNKNOWN": "x" } }), /Unknown mapped/);
  assert.throws(() => adaptForecastFutureWeeklyCsv(csv.replace("BG001", "UNKNOWN"), options), /Unknown menu SKU/);
  assert.throws(() => adaptForecastFutureWeeklyCsv(csv.replace("SKU-M-BG001", "beef"), options), /Invalid menu SKU/);
});

for (const value of ["", " ", "NaN", "Infinity", "-1", "0x10", "1e999"]) {
  test(`reject missing/invalid quantity ${JSON.stringify(value)}`, () => {
    assert.throws(() => adaptForecastFutureWeeklyCsv(`${header}\n2027-12-27,SKU-M-BG001,1,${value}`, options), /numeric|nonnegative/);
  });
}
test("accept zero and decimal quantity without rounding", () => {
  for (const qty of [0, 0.125, 1e3]) assert.equal(adaptForecastFutureWeeklyCsv(`${header}\n2027-12-27,SKU-M-BG001,1,${qty}`, options).forecasts[0].forecastQuantity, qty);
});
for (const value of ["", "0", "9", "1.5", "NaN"]) {
  test(`reject invalid row horizon ${JSON.stringify(value)}`, () => {
    assert.throws(() => adaptForecastFutureWeeklyCsv(`${header}\n2027-12-27,SKU-M-BG001,${value},1`, options), /numeric|horizon/);
  });
}
test("dates: invalid calendar dates, non-Monday and contradictory horizon rejected", () => {
  for (const date of ["2027-02-29", "2027-13-01", "27-12-2027", "", "2027-12-27T00:00:00Z", "2027-12-28", "2028-01-03"]) {
    assert.throws(() => adaptForecastFutureWeeklyCsv(csv.replace("2027-12-27", date), options), /date|Monday|horizon/);
  }
});
test("metadata: require identifiers, strict as-of dates, chronology and full 1-8 weeks", () => {
  for (const patch of [{ runId: " " }, { modelVersion: "" }, { dataAsOfDate: "2027-02-29" },
    { dataAsOfDate: "2026-06-30" }, { lastObservedWeek: "2027-12-19" }, { firstForecastWeek: "2028-01-03" },
    { forecastEndDate: "2028-01-01" }, { forecastEndDate: "2028-03-05" }]) {
    assert.throws(() => adaptForecastFutureWeeklyCsv(csv, { ...options, ...patch }));
  }
});
test("CSV validation: BOM/quoted/reordered headers work; malformed schema/rows fail", () => {
  assert.equal(adaptForecastFutureWeeklyCsv('\uFEFFforecast_qty,horizon_wk,menu_id,week_start\r\n54.033,1,"SKU-M-BG001",2027-12-27', options).forecasts[0].forecastQuantity, 54.033);
  for (const bad of ["", header, "wrong,header\n1,2", `${header},forecast_qty\n${row},1`, `${header}\n${row},extra`,
    `${header}\n2027-12-27,SKU-M-BG001,1`, `${header}\n\"unclosed`, `${csv}\n${row}`]) {
    assert.throws(() => adaptForecastFutureWeeklyCsv(bad, options));
  }
});
test("missing weeks/SKUs are blocked; no extrapolation", () => {
  assert.throws(() => adaptForecastFutureWeeklyCsv(csv, { ...options, forecastEndDate: "2028-01-09" }), /Missing forecast/);
  assert.throws(() => adaptForecastFutureWeeklyCsv(csv, { ...options, skuCatalog: { ...options.skuCatalog, "SKU-A-BC001": { unit: "units" } } }), /Missing forecast/);
});
test("units require explicit catalog; incompatible physical units rejected", () => {
  assert.throws(() => adaptForecastFutureWeeklyCsv(csv, { ...options, skuCatalog: {} }), /catalog/);
  assert.throws(() => adaptForecastFutureWeeklyCsv(`${header},unit\n${row},kg`, options), /unit/);
  assert.throws(() => adaptForecastFutureWeeklyCsv(csv, { ...options, skuCatalog: { "SKU-M-BG001": { unit: "kg" } } } as unknown as ForecastAdapterOptions), /unit/);
});
test("demo labeling cannot be omitted or combined with model source", () => {
  assert.equal(adaptForecastFutureWeeklyCsv(csv, options).run.status, "historical_synthetic_demo");
  assert.equal(adaptForecastFutureWeeklyCsv(csv, { ...options, sourceType: "model" }).run.status, "ready");
  assert.throws(() => adaptForecastFutureWeeklyCsv(csv, { ...options, sourceType: "model", fixtureLabel: "historical-synthetic-demo" }), /demo label/);
});
test("inventory guard blocks 2026 mismatch, invalid dates, and real inventory even on same date", () => {
  const result = loadForecastV4Demo();
  assert.throws(() => validateForecastInventoryAsOf(result, { asOfDate: "2026-06-30", sourceType: "model" }), /does not match/);
  assert.throws(() => validateForecastInventoryAsOf(result, { asOfDate: "2027-12-26", sourceType: "model" }), /Demo/);
  assert.throws(() => validateForecastInventoryAsOf(result, { asOfDate: "2027-02-29", sourceType: "demo" }), /Invalid/);
  validateForecastInventoryAsOf(result, { asOfDate: "2027-12-26", sourceType: "demo" });
  assert.throws(() => validateForecastInventoryAsOf({ ...result, run: { ...result.run, status: "invalid" } },
    { asOfDate: "2027-12-26", sourceType: "demo" }), /Invalid forecast/);
});
test("model preparation verifies feature order, version, transform and horizon", () => {
  const { manifest, modelInfo } = fixture;
  assert.equal(modelInfo.feature_columns.length, 50);
  validateForecastV4ModelMetadata(manifest, modelInfo, modelInfo.feature_columns);
  assert.throws(() => validateForecastV4ModelMetadata(manifest, modelInfo, [...modelInfo.feature_columns].reverse()), /exact order/);
  assert.throws(() => validateForecastV4ModelMetadata({ ...manifest, model_variant: "other" }, modelInfo, modelInfo.feature_columns), /version/);
  assert.throws(() => validateForecastV4ModelMetadata({ ...manifest, target_transform: "raw" }, modelInfo, modelInfo.feature_columns), /transform/);
  assert.throws(() => validateForecastV4ModelMetadata({ ...manifest, forecast_weeks: 9 }, modelInfo, modelInfo.feature_columns), /horizon/);
});
test("standalone demo displays warning, historical dates and all 172 rows", () => {
  const html = renderToStaticMarkup(createElement(ForecastV4Demo));
  assert.match(html, /Historical\/Synthetic Demo/);
  assert.match(html, /ไม่ใช่ยอดพยากรณ์ปัจจุบัน/);
  assert.match(html, /2027-12-26/);
  assert.equal((html.match(/<th scope="row">/g) ?? []).length, 172);
});
