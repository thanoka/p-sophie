import fixture from "./forecastV4Fixture.json";
import { adaptForecastFutureWeeklyCsv, type ForecastSkuCatalog } from "./forecastV4Adapter";
import { validateForecastV4ModelMetadata } from "./forecastV4Model";

export function loadForecastV4Demo() {
  const { manifest, modelInfo } = fixture;
  validateForecastV4ModelMetadata(manifest, modelInfo, modelInfo.feature_columns);
  const run = adaptForecastFutureWeeklyCsv(fixture.csv, {
    runId: fixture.runId, modelVersion: manifest.model_variant,
    dataAsOfDate: manifest.stock_as_of_date, lastObservedWeek: manifest.last_observed_week,
    firstForecastWeek: manifest.first_forecast_week, forecastEndDate: manifest.forecast_end_date,
    // Validate runtime values in the adapter; JSON imports widen string literals.
    skuCatalog: fixture.skuCatalog as ForecastSkuCatalog, sourceType: "demo",
  });
  if (run.run.horizonWeeks !== manifest.forecast_weeks) throw new Error("Manifest horizon does not match CSV.");
  return run;
}
