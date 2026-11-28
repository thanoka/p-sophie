import fixture from "./forecastV4Fixture.json";
import { validateForecastV4ModelMetadata, type ForecastV4ModelInput } from "./forecastV4Model";
import { addDays, dateOnly, requiredNumber } from "./supabaseDataAdapter";

/** Read from the actual Downloads ZIP/notebook on 2026-11-24, never unpickled. */
export const v4ArtifactInspection = {
  modelFile: "global_v4_loss_model.joblib", modelBytes: 468816,
  modelSHA256: "b8c4089c0a2a4d9ff06b3248582dbd4a0b8187e49fe629488bf5653a85d9db65",
  archiveSHA256: fixture.provenance.sha256,
  selectedVariant: fixture.modelInfo.selected_variant,
  featureColumns: fixture.modelInfo.feature_columns,
  targetTransform: fixture.modelInfo.target_transform,
  runtimeDependencies: ["lightgbm", "scikit-learn", "joblib", "pandas", "matplotlib", "numpy"],
  runtimeVersionsPinned: false,
  sourceRunAsOfDate: fixture.manifest.stock_as_of_date,
  sourceRunIsLive: false,
} as const;
const contextKeys = ["promotion", "promotion_items", "promotion_archive", "promo_archive_items", "festival_calendar", "menu"] as const;
export function inspectV4InferenceReadiness(input: ForecastV4ModelInput, scope: { mode: "live" | "simulation"; today: string }, audit: {
  contextKnownOnVerified?: boolean; featureBuilderParityVerified?: boolean; categoricalAndNaNHandlingVerified?: boolean; runtimeVersionsPinned?: boolean;
} = {}) {
  const blockers = new Set<string>(["PYTHON_INFERENCE_RUNNER_NOT_CONNECTED"]);
  try {
    validateForecastV4ModelMetadata(fixture.manifest, fixture.modelInfo, input.featureColumns);
  } catch { blockers.add("MODEL_FEATURE_NAMES_ORDER_OR_TRANSFORM_MISMATCH"); }
  if (input.modelVersion !== `sha256:${v4ArtifactInspection.modelSHA256}`) blockers.add("UNIQUE_MODEL_ARTIFACT_VERSION_REQUIRED");
  if (!input.runId.trim() || !Number.isInteger(input.horizonWeeks) || input.horizonWeeks < 1 || input.horizonWeeks > 8) blockers.add("INVALID_RUN_OR_HORIZON");
  try {
    if (dateOnly(input.dataAsOfDate) !== input.dataAsOfDate || dateOnly(scope.today) !== scope.today || new Date(input.dataAsOfDate).getUTCDay() !== 0 || scope.mode === "live" && input.dataAsOfDate > scope.today) throw Error("Invalid as-of");
    const seen = new Set<string>(), skus = new Set<string>();
    for (const row of input.historyWeekly) {
      const day = dateOnly(row.week_start), key = JSON.stringify([row.sku_id, day]);
      if (!row.sku_id.trim() || day !== row.week_start || new Date(day).getUTCDay() !== 1 || addDays(day, 6) > input.dataAsOfDate || seen.has(key)) throw Error("Invalid history");
      requiredNumber(row.target_qty, "weekly target"); seen.add(key); skus.add(row.sku_id);
    }
    if (!skus.size) throw Error("Missing history");
    for (const sku of skus) for (let lag = 0; lag < 8; lag++) if (!seen.has(JSON.stringify([sku, addDays(input.dataAsOfDate, -6 - lag * 7)]))) blockers.add("EIGHT_PRIOR_WEEKS_PER_SKU_NOT_VERIFIED");
  } catch { blockers.add("INVALID_OR_FUTURE_WEEKLY_HISTORY"); }
  if (!input.contextTables || contextKeys.some(key => !Array.isArray(input.contextTables[key])) || !input.contextTables.menu.length) blockers.add("REQUIRED_RAW_CONTEXT_TABLES_MISSING");
  if (!audit.contextKnownOnVerified) blockers.add("CONTEXT_KNOWN_ON_AND_COVERAGE_NOT_VERIFIED");
  if (!audit.featureBuilderParityVerified) blockers.add("PYTHON_FEATURE_BUILDER_PARITY_NOT_VERIFIED");
  if (!audit.categoricalAndNaNHandlingVerified) blockers.add("CATEGORICAL_AND_MISSING_FEATURE_HANDLING_NOT_VERIFIED");
  if (!audit.runtimeVersionsPinned) blockers.add("COMPATIBLE_PYTHON_RUNTIME_VERSIONS_NOT_PINNED");
  return { inferenceReady: false as const, inputChecksPassed: blockers.size === 1, blockers: [...blockers], featureCount: v4ArtifactInspection.featureColumns.length, requiredContextTables: [...contextKeys], artifactSHA256: v4ArtifactInspection.modelSHA256 };
}
