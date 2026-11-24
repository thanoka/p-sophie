import type { ForecastHorizonWeek } from "./forecastV4Contract";

// Transport-neutral preparation only. No Python execution, framework, or network calls.
export interface ForecastV4ModelInput {
  runId: string;
  modelVersion: string;
  dataAsOfDate: string;
  horizonWeeks: ForecastHorizonWeek;
  featureColumns: readonly string[];
  historyWeekly: { week_start: string; sku_id: string; target_qty: number }[];
  // Raw source tables consumed by the existing Python feature builder.
  contextTables: Record<"promotion" | "promotion_items" | "promotion_archive" | "promo_archive_items" |
    "festival_calendar" | "menu", readonly Record<string, unknown>[]>;
  /** Server-owned preparation evidence, never browser readiness assertions. */
  dataPreparation?: {
    mode: "live" | "simulation"; dataSource: "supabase";
    quantityMeaning: "team-confirmed-net-nonnegative" | "raw-colab-quantity";
    rulesReference: string | null; dataAvailabilityDate: string | null;
    trainingDataThrough: string | null; trainingReference: string | null;
    knownOnColumns: Partial<Record<keyof ForecastV4ModelInput["contextTables"], string>>;
    contextReference: string | null;
  };
}

export interface ForecastV4ModelInfo {
  selected_variant: string;
  target_transform: string;
  feature_columns: readonly string[];
}

export interface ForecastV4Manifest {
  model_variant: string;
  target_transform: string;
  forecast_method: string;
  forecast_weeks: number;
  last_observed_week: string;
  stock_as_of_date: string;
  first_forecast_week: string;
  forecast_end_date: string;
}

export function validateForecastV4ModelMetadata(
  manifest: ForecastV4Manifest, model: ForecastV4ModelInfo, expectedFeatureColumns: readonly string[],
) {
  if (!model.selected_variant.trim() || manifest.model_variant !== model.selected_variant ||
      manifest.target_transform !== model.target_transform || model.target_transform !== "log1p") {
    throw new Error("Model version or target transform does not match supported V4 metadata.");
  }
  if (!expectedFeatureColumns.length || model.feature_columns.length !== expectedFeatureColumns.length ||
      new Set(model.feature_columns).size !== model.feature_columns.length ||
      model.feature_columns.some((column, index) => column !== expectedFeatureColumns[index])) {
    throw new Error("Feature columns must match the model in exact order.");
  }
  if (!manifest.forecast_method.startsWith("Recursive multi-week forecast") ||
      !Number.isInteger(manifest.forecast_weeks) || manifest.forecast_weeks < 1 || manifest.forecast_weeks > 8) {
    throw new Error("Unsupported forecast method or horizon.");
  }
}
