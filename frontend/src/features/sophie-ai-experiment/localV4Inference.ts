import { verifyAuthenticatedUser, type AuthPort } from "../../lib/auth";
import type { ForecastV4ModelInput, ForecastV4Manifest } from "./forecastV4Model";
import { adaptForecastFutureWeeklyCsv, type ForecastSkuCatalog } from "./forecastV4Adapter";
import { inspectV4InferenceReadiness, v4ArtifactInspection } from "./v4InferenceReadiness";
import { artifactTrainingDataThrough, buildColabModelInput } from "./colabPreparationBridge";

export type LocalV4Origin = "historical_simulation" | "validated_live";
export const localV4ModelVersion = `sha256:${v4ArtifactInspection.modelSHA256}`;
export interface LocalV4Output {
  execution: "local_lightgbm_v4";
  origin: LocalV4Origin;
  runId: string;
  modelVersion: string;
  modelTrainingPerformed: false;
  manifest: ForecastV4Manifest & { model_artifact_version: string };
  skuCatalog: ForecastSkuCatalog;
  csv: string;
  rowCount: number;
}

/** Reuses Phase 1 CSV/Forecast contracts. The outer origin preserves simulation
 * semantics because the original inner contract only has model/demo sources. */
export function adaptLocalV4Output(value: LocalV4Output, expected: {
  runId: string; dataAsOfDate: string; horizonWeeks: number; origin: LocalV4Origin;
}) {
  if (!value || value.execution !== "local_lightgbm_v4" || value.modelTrainingPerformed !== false ||
      value.origin !== expected.origin || value.runId !== expected.runId || value.modelVersion !== localV4ModelVersion ||
      value.manifest?.model_artifact_version !== localV4ModelVersion || value.manifest?.stock_as_of_date !== expected.dataAsOfDate ||
      value.manifest?.forecast_weeks !== expected.horizonWeeks || value.manifest?.model_variant !== "Log_L2" ||
      value.manifest?.target_transform !== "log1p" || !value.manifest.forecast_method.startsWith("Recursive multi-week forecast")) {
    throw new Error("PYTHON_OUTPUT_PROVENANCE_MISMATCH");
  }
  const forecast = adaptForecastFutureWeeklyCsv(value.csv, {
    runId: value.runId, modelVersion: value.modelVersion, dataAsOfDate: value.manifest.stock_as_of_date,
    lastObservedWeek: value.manifest.last_observed_week, firstForecastWeek: value.manifest.first_forecast_week,
    forecastEndDate: value.manifest.forecast_end_date, skuCatalog: value.skuCatalog,
    sourceType: expected.origin === "validated_live" ? "model" : "demo",
  });
  if (!Number.isInteger(value.rowCount) || value.rowCount !== forecast.forecasts.length) throw new Error("PYTHON_OUTPUT_ROW_COUNT_MISMATCH");
  return { execution: value.execution, origin: value.origin, forecast };
}

export interface TrustedV4Preparation {
  input: ForecastV4ModelInput | null;
  blockers: readonly string[];
  // Only a server-owned data provider may supply these assertions. They are
  // deliberately not accepted by an HTTP endpoint or from browser JSON.
  audit: {
    contextKnownOnVerified: boolean; featureBuilderParityVerified: boolean;
    categoricalAndNaNHandlingVerified: boolean; runtimeVersionsPinned: boolean;
    modelTrainingThrough?: string; modelTrainingCutoffReference?: string;
  };
}

/** getUser verification always precedes reads or Python execution. No demo fallback. */
export async function executeAuthenticatedLocalV4(options: {
  auth: Pick<AuthPort, "getUser">; mode: "live" | "simulation"; today: string;
  prepare: () => Promise<TrustedV4Preparation>;
  predict: (input: ForecastV4ModelInput, origin: LocalV4Origin) => Promise<LocalV4Output>;
}) {
  const identity = await verifyAuthenticatedUser(options.auth);
  if (identity.status !== "authenticated") return { status: identity.status === "error" ? "auth_error" : "authentication_required", blockers: [identity.reason] } as const;
  const prepared = await options.prepare();
  const blockers = new Set(prepared.blockers);
  if (!prepared.input) blockers.add("VALIDATED_MODEL_INPUT_REQUIRED");
  else {
    const readiness = inspectV4InferenceReadiness(prepared.input, { mode: options.mode, today: options.today }, prepared.audit);
    // This Phase 6 function connects the process. All data-quality blockers stay.
    for (const blocker of readiness.blockers) if (blocker !== "PYTHON_INFERENCE_RUNNER_NOT_CONNECTED") blockers.add(blocker);
    if (options.mode === "live") {
      const joined = buildColabModelInput({ preparation: { modelInputDraft: prepared.input, validation: { forecastSourcesReady: true } }, runId: prepared.input.runId, horizonWeeks: prepared.input.horizonWeeks, mode: "live", context: prepared.input.contextTables, evidence: prepared.input.dataPreparation ?? null });
      for (const blocker of joined.blockers) blockers.add(blocker);
      if (joined.input) prepared.input = joined.input;
      if (prepared.input.dataAsOfDate < artifactTrainingDataThrough || prepared.audit.modelTrainingThrough !== artifactTrainingDataThrough) blockers.add("ARTIFACT_TRAINING_PERIOD_NOT_VALID_FOR_ASOF");
      const cutoff = prepared.audit.modelTrainingThrough;
      if (!cutoff || !/^\d{4}-\d{2}-\d{2}$/.test(cutoff) || !Number.isFinite(Date.parse(cutoff)) ||
          new Date(cutoff).toISOString().slice(0, 10) !== cutoff || cutoff > prepared.input.dataAsOfDate ||
          !prepared.audit.modelTrainingCutoffReference?.trim()) blockers.add("MODEL_TRAINING_CUTOFF_NOT_VERIFIED_ASOF");
    }
  }
  if (blockers.size || !prepared.input) return { status: "blocked", blockers: [...blockers] } as const;
  const origin: LocalV4Origin = options.mode === "live" ? "validated_live" : "historical_simulation";
  const output = await options.predict(prepared.input, origin);
  return { status: "ready", ...adaptLocalV4Output(output, { ...prepared.input, origin }) } as const;
}
