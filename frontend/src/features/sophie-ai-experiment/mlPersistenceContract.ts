import { approvedLivePolicy, validateApprovedLiveMethodology } from "./liveModelMethodology";
export type PreparedWeeklyRow = {
  feature_schema?:"colab_v4_50"|"live_sales_calendar_13";
  owner_id:string; preparation_run_id:string; sku_id:string; week_start:string; cutoff:string;
  target_qty:number; features:(number|string|null)[]; feature_order:string[]; pipeline_version:string;
  source_provenance:Record<string,unknown>; validation_metadata:Record<string,unknown>;
  dataset_sha256:string;
};
/** Only verified, complete Supabase preparations can cross the persistence boundary. */
export function validatePreparedRows(rows:readonly PreparedWeeklyRow[], expectedFeatures:readonly string[]) {
  if(!rows.length||rows.length>25000||![13,50].includes(expectedFeatures.length)||new Set(expectedFeatures).size!==expectedFeatures.length)throw Error("BOUNDED_APPROVED_FEATURE_DATASET_REQUIRED");
  const seen=new Set<string>(), first=rows[0];
  for(const r of rows){
    const schema=r.feature_schema??"colab_v4_50";
    if(!["colab_v4_50","live_sales_calendar_13"].includes(schema))throw Error("UNKNOWN_FEATURE_SCHEMA");
    if((schema==="colab_v4_50"?50:13)!==expectedFeatures.length || schema==="live_sales_calendar_13"&&typeof r.validation_metadata.approvalReference!=="string" || schema==="live_sales_calendar_13"&&!String(r.validation_metadata.approvalReference??"").trim())throw Error("FEATURE_CONFIGURATION_APPROVAL_REQUIRED");
    if(schema==="live_sales_calendar_13") {
      if(JSON.stringify(expectedFeatures)!==JSON.stringify(approvedLivePolicy.featureOrder))throw Error("LIVE_FEATURE_ORDER_NOT_APPROVED");
      validateApprovedLiveMethodology(r.validation_metadata);
    }
    if((first.feature_schema??"colab_v4_50")!==schema)throw Error("MIXED_FEATURE_SCHEMA");
    if(r.owner_id!==first.owner_id||r.preparation_run_id!==first.preparation_run_id||r.cutoff!==first.cutoff||r.dataset_sha256!==first.dataset_sha256)throw Error("MIXED_PREPARATION_RUN");
    if(!r.owner_id||!r.preparation_run_id||!r.sku_id||!r.pipeline_version||!/^\d{4}-\d{2}-\d{2}$/.test(r.week_start)||!/^\d{4}-\d{2}-\d{2}$/.test(r.cutoff))throw Error("INVALID_PREPARATION_IDENTITY");
    const week=new Date(r.week_start+"T00:00:00Z");
    if(!Number.isFinite(week.getTime())||week.toISOString().slice(0,10)!==r.week_start||week.getUTCDay()!==1||new Date(week.getTime()+6*86400000).toISOString().slice(0,10)>r.cutoff)throw Error("INCOMPLETE_TRAINING_WEEK");
    if(!Number.isFinite(r.target_qty)||r.target_qty<0||r.features.length!==expectedFeatures.length||!r.features.every((v,i)=>expectedFeatures[i]==="sku_id" ? v===r.sku_id : v===null || typeof v==="number" && Number.isFinite(v))||JSON.stringify(r.feature_order)!==JSON.stringify(expectedFeatures)||! /^[a-f0-9]{64}$/.test(r.dataset_sha256))throw Error("INVALID_FEATURE_VALUES_OR_ORDER");
    if(r.source_provenance.source!=="authenticated_supabase"||r.validation_metadata.trainingReady!==true||r.validation_metadata.featureParityVerified!==true||r.source_provenance.complete!==true||r.source_provenance.quantityMeaning!=="team-confirmed-net-nonnegative"||typeof r.source_provenance.rulesReference!=="string"||!String(r.source_provenance.rulesReference).trim())throw Error("UNVERIFIED_DATASET");
    const key=JSON.stringify([r.sku_id,r.week_start]);if(seen.has(key))throw Error("DUPLICATE_WEEKLY_ROW");seen.add(key);
  }
}
