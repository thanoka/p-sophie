import { adaptApprovedLiveForecast, connectApprovedLiveAdvice } from "./approvedLiveForecast";
import { menuRecord,bomRecord,skuMasterRecord,inventoryRecord,inventorySnapshot,mapColumns,knownMappings,type Row } from "./supabaseDataAdapter";
import type { AdviceLocale } from "./adviceMessengerAdapter";
export type LocalLiveCandidate = Parameters<typeof adaptApprovedLiveForecast>[0] & {
  activationApproved:boolean; persistenceVerified:boolean;
  adviceSources:{tables:Record<string,Row[]>;columns:Record<string,string[]>;sourceRunId:string};
};
/** Trusted local/server bundle only. No HTTP request accepts this object.
 * Forecast, Advice and Messenger use one run object; activation remains separate.
 */
export function prepareLocalLiveCandidate(bundle:LocalLiveCandidate,locale:AdviceLocale,generatedAt:string) {
  const forecast=adaptApprovedLiveForecast(bundle);
  const activationBlockers=[...(!bundle.persistenceVerified?["ML_PERSISTENCE_NOT_VERIFIED"]:[]),...(!bundle.activationApproved?["LIVE_ACTIVATION_NOT_APPROVED"]:[])];
  const base={mode:"live_candidate" as const,sourceLabel:"VALIDATED LIVE CANDIDATE" as const,forecast,liveEnabled:false as const,activationBlockers};
  try {
    const {tables,columns}=bundle.adviceSources;
    const windows=bundle.confirmedMenuAvailability?.windows;
    if(!windows)throw Error("VERIFIED_MENU_AVAILABILITY_REQUIRED");
    // Include partially available/cold-start menus in Advice scope so their
    // omitted predictions cannot certify ingredient sufficiency or exact surplus.
    const intended=new Set(Object.entries(windows).filter(([,w])=>w.availableFrom<=forecast.run.forecastEndDate && (w.availableThrough===null || w.availableThrough>=forecast.run.firstForecastWeek)).map(([sku])=>sku));
    const menus=tables.Menu.map(row=>menuRecord(mapColumns(row,knownMappings.Menu,columns.Menu))).filter(row=>intended.has(row.menuSkuId));
    const bom=tables.BOM.map(row=>bomRecord(mapColumns(row,knownMappings.BOM,columns.BOM))).filter(row=>intended.has(row.menuSkuId));
    const masters=tables.SKU_Master.map(row=>skuMasterRecord(mapColumns(row,knownMappings.SKU_Master,columns.SKU_Master)));
    const stock=tables.SKU.map(row=>inventoryRecord(mapColumns(row,knownMappings.SKU,columns.SKU)));
    const inventory=inventorySnapshot(stock,{asOfDate:forecast.run.dataAsOfDate,today:forecast.run.dataAsOfDate,mode:"live"},masters.map(row=>row.ingredientSkuId));
    const connected=connectApprovedLiveAdvice({forecast,locale,advice:{menus,bom,masters,
      completeBomMenuSkuIds:[], // Extraction completeness alone does not certify recipe completeness.
      inventory:{...inventory,sourceType:"model",snapshotId:`supabase:${bundle.adviceSources.sourceRunId}:${forecast.run.dataAsOfDate}`},
      packSizesBase:Object.fromEntries(masters.map(row=>[row.ingredientSkuId,null])),
      pendingPurchaseOrders:Object.fromEntries(masters.map(row=>[row.ingredientSkuId,{status:"unknown" as const,quantityBase:null}])),
      dataSource:"supabase",analysisId:`live:${forecast.run.runId}`,generatedAt}});
    return {...base,advice:connected.advice,messenger:connected.messenger,status:"review_ready" as const,
      intendedMenuCount:menus.length,forecastMenuCount:Object.keys(bundle.metadata.skuCatalog).length,
      adviceLimitations:["Partial/future menu weeks have no fabricated predictions","Recipe completeness not independently confirmed","Pending PO and purchase-pack quantities remain Unknown"]};
  } catch {
    return {...base,status:"forecast_ready_advice_blocked" as const,advice:null,messenger:null,adviceLimitations:["VALIDATED_ADVICE_SOURCE_BUNDLE_REQUIRED"]};
  }
}
