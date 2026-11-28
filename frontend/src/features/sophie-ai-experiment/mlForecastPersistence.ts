import {validatePreparedRows,type PreparedWeeklyRow} from "./mlPersistenceContract";
import {validateLiveModelEvidence,type ApprovedLiveModelEvidence} from "./approvedLiveForecast";
export interface ForecastPersistencePreparation {

 verifiedOwnerId:string;
 forecast:import("./forecastV4Contract").ForecastV4Run;
 preparation:readonly PreparedWeeklyRow[]; featureOrder:readonly string[];
 mode:"live"|"simulation"; modelTrainingThrough:string; artifactReference:Record<string,unknown>;
 validationMetrics:Record<string,unknown>; outputSha256:string;
 liveModelEvidence?:ApprovedLiveModelEvidence;

}
/** Pure local preparation. Does not authorize or perform database writes. */
export function prepareForecastPersistenceRows(options:ForecastPersistencePreparation) {
 validatePreparedRows(options.preparation,options.featureOrder);
 const {forecast,mode}=options, first=options.preparation[0];
 if(!options.verifiedOwnerId||first.owner_id!==options.verifiedOwnerId||forecast.run.dataAsOfDate!==first.cutoff||
    !/^[a-f0-9]{64}$/.test(options.outputSha256)||!Object.keys(options.artifactReference).length||
    !Object.keys(options.validationMetrics).length)throw Error("UNVERIFIED_FORECAST_PROVENANCE");
 if(mode==="live"&&(forecast.run.sourceType!=="model"||forecast.run.status!=="ready"||
    !/^\d{4}-\d{2}-\d{2}$/.test(options.modelTrainingThrough)||options.modelTrainingThrough>first.cutoff))throw Error("LIVE_MODEL_LEAKAGE_GUARD");
 if(mode==="live"&&(!options.preparation.every(row=>row.source_provenance.quantityMeaning==="team-confirmed-net-nonnegative")||!String(options.artifactReference.sha256??"").match(/^[a-f0-9]{64}$/)))throw Error("VERIFIED_LIVE_TARGET_AND_ARTIFACT_REQUIRED");
 if(mode==="live") {
  if(!options.liveModelEvidence)throw Error("VERIFIED_SEPARATE_LIVE_MODEL_REQUIRED");
  validateLiveModelEvidence(options.liveModelEvidence,first.cutoff,forecast.run.modelVersion);
  if(first.feature_schema!=="live_sales_calendar_13" || options.liveModelEvidence.trainingThrough!==options.modelTrainingThrough || options.artifactReference.sha256!==options.liveModelEvidence.artifactSha256)throw Error("LIVE_MODEL_PREPARATION_SCHEMA_MISMATCH");
 }
 if(mode==="simulation"&&forecast.run.sourceType!=="demo")throw Error("SIMULATION_SOURCE_REQUIRED");
 if(!forecast.forecasts.length||forecast.forecasts.length>10000)throw Error("BOUNDED_FORECAST_REQUIRED");
 const seen=new Set<string>();
 const rows=forecast.forecasts.map(point=>{
   const history=options.preparation.filter(r=>r.sku_id===point.menuSkuId).sort((a,b)=>a.week_start.localeCompare(b.week_start)).at(-1);
   const key=JSON.stringify([point.menuSkuId,point.weekStart]);
   if(!history||seen.has(key)||!Number.isFinite(point.forecastQuantity)||point.forecastQuantity<0||
      point.unit!=="units"||point.weekStart<=first.cutoff)throw Error("INVALID_FORECAST_OUTPUT");
   seen.add(key);
   return {owner_id:first.owner_id,model_run_id:forecast.run.runId,preparation_run_id:first.preparation_run_id,
     sku_id:point.menuSkuId,preparation_week_start:history.week_start,forecast_week_start:point.weekStart,
     as_of_date:first.cutoff,forecast_qty:point.forecastQuantity,unit:"units",mode,
     model_version:forecast.run.modelVersion,training_through:options.modelTrainingThrough,feature_schema:first.feature_schema??"colab_v4_50",validation_metrics:mode==="live" ? {...options.validationMetrics,
       approvalReference:history.validation_metadata.approvalReference,
       validationPassed:options.liveModelEvidence!.validationPassed,
       naiveBaselineComparisonPassed:options.liveModelEvidence!.naiveBaselineComparisonPassed,
       frozenModelHoldoutEvaluationPassed:options.liveModelEvidence!.frozenModelHoldoutEvaluationPassed,
       validationReference:options.liveModelEvidence!.validationReference} : options.validationMetrics,
     artifact_reference:options.artifactReference,output_sha256:options.outputSha256};
 });
 return rows;
}
