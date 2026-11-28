import { adaptForecastFutureWeeklyCsv, type ForecastAdapterOptions } from "./forecastV4Adapter";
import { validatePreparedRows, type PreparedWeeklyRow } from "./mlPersistenceContract";
import { approvedLivePolicy } from "./liveModelMethodology";
import { localV4ModelVersion } from "./localV4Inference";
import { analyzeForecastV4 } from "./suggestAdviceEngine";
import { adaptAdviceForMessenger, type AdviceLocale } from "./adviceMessengerAdapter";
import type { SuggestAdviceInput } from "./suggestAdviceContract";
import type { ForecastV4Run } from "./forecastV4Contract";

/** Server-owned evidence, never accepted from a browser request body. */
export interface ApprovedLiveModelEvidence {
  featureSchema: "live_sales_calendar_13";
  featureOrder: readonly string[];
  artifactSha256: string;
  trainingThrough: string;
  targetTransform: "log1p";
  forecastMethod: "recursive";
  validationPassed: boolean;
  naiveBaselineComparisonPassed: boolean;
  frozenModelHoldoutEvaluationPassed: boolean;
  validationReference: string;
  runtimeCompatibilityVerified: boolean;
}
const isoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;

export function validateLiveModelEvidence(model: ApprovedLiveModelEvidence, cutoff: string, modelVersion: string): void {
  if(model.featureSchema !== "live_sales_calendar_13" ||
     JSON.stringify(model.featureOrder) !== JSON.stringify(approvedLivePolicy.featureOrder) ||
     !/^[a-f0-9]{64}$/.test(model.artifactSha256) || modelVersion !== "sha256:"+model.artifactSha256 ||
     modelVersion === localV4ModelVersion || !isoDate(model.trainingThrough) || !isoDate(cutoff) || model.trainingThrough > cutoff ||
     model.targetTransform !== "log1p" || model.forecastMethod !== "recursive" ||
     model.validationPassed !== true || model.naiveBaselineComparisonPassed !== true ||
     model.frozenModelHoldoutEvaluationPassed !== true || model.runtimeCompatibilityVerified !== true || !model.validationReference?.trim()) {
    throw Error("VERIFIED_SEPARATE_LIVE_MODEL_REQUIRED");
  }
}

/** Future trusted server runner output -> the existing single Forecast V4 result.
 * This does not load/train a model, call a database, enable a route or enable Live UI.
 */
export function adaptApprovedLiveForecast(options: {
  preparation: readonly PreparedWeeklyRow[]; verifiedOwnerId: string;
  model: ApprovedLiveModelEvidence; csv: string;
  confirmedMenuAvailability?: { rulesReference: string; windows: Readonly<Record<string,{availableFrom:string;availableThrough:string|null}>> };
  metadata: Omit<ForecastAdapterOptions, "sourceType" | "fixtureLabel">;
}): ForecastV4Run {
  validatePreparedRows(options.preparation, approvedLivePolicy.featureOrder);
  if(options.preparation.some(row => row.feature_schema !== "live_sales_calendar_13" || row.owner_id !== options.verifiedOwnerId) || !options.verifiedOwnerId)throw Error("LIVE_PREPARATION_OWNER_OR_SCHEMA_MISMATCH");
  const cutoff=options.preparation[0].cutoff;
  validateLiveModelEvidence(options.model, cutoff, options.metadata.modelVersion);
  if(cutoff !== options.metadata.dataAsOfDate)throw Error("LIVE_PREPARATION_ASOF_MISMATCH");
  const menus=[...new Set(options.preparation.map(row=>row.sku_id))].sort();
  const catalog=Object.keys(options.metadata.skuCatalog).sort();
  if(catalog.some(sku=>!menus.includes(sku)))throw Error("LIVE_FORECAST_MENU_SCOPE_MISMATCH");
  if(JSON.stringify(menus)!==JSON.stringify(catalog)) {
    const availability=options.confirmedMenuAvailability;
    if(!availability?.rulesReference.trim())throw Error("LIVE_FORECAST_MENU_SCOPE_MISMATCH");
    for(const sku of menus) {
      const window=availability.windows[sku];
      if(!window || !isoDate(window.availableFrom) || window.availableThrough!==null&&!isoDate(window.availableThrough))throw Error("VERIFIED_FORECAST_AVAILABILITY_REQUIRED");
      const full=window.availableFrom<=options.metadata.firstForecastWeek && (window.availableThrough===null || window.availableThrough>=options.metadata.forecastEndDate);
      if(full!==catalog.includes(sku))throw Error("LIVE_FORECAST_MENU_SCOPE_MISMATCH");
    }
  }
  return adaptForecastFutureWeeklyCsv(options.csv,{...options.metadata,sourceType:"model"});
}

/** Forecast, Advice and Messenger retain the same validated run and raw quantities. */
export function connectApprovedLiveAdvice(options: {
  forecast: ForecastV4Run; advice: Omit<SuggestAdviceInput,"forecast">; locale: AdviceLocale;
}) {
  if(options.forecast.run.sourceType !== "model" || options.forecast.run.status !== "ready" ||
     options.advice.dataSource !== "supabase" || options.advice.inventory.sourceType !== "model")throw Error("LIVE_ADVICE_SOURCE_MISMATCH");
  // Existing engine retains snapshot/as-of, BOM, units and Unknown PO guards.
  const advice=analyzeForecastV4({...options.advice,forecast:options.forecast});
  const messenger=adaptAdviceForMessenger(advice,options.locale);
  return {mode:"live" as const,forecast:options.forecast,advice,messenger,liveEnabled:false as const};
}
