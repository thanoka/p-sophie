import { createHash } from "node:crypto";
import { getVerifiedServerContext } from "../../../../lib/supabase-server";
import { forecastPreparationEvidence } from "../../../../lib/forecast-preparation-evidence";
import { prepareAuthenticatedForecastData, bangkokToday } from "../../../../features/sophie-ai-experiment/authenticatedForecastPreparation";
import { exportPreparation, liveObservationCutoff } from "../../../../features/sophie-ai-experiment/realDataPreparationExport";
import type { ReadClient } from "../../../../features/sophie-ai-experiment/supabaseForecastRepository";
import type { AuthPort } from "../../../../lib/auth";
export const dynamic="force-dynamic";
export async function GET(request: Request) {
  const headers={"Cache-Control":"private, no-store"};
  try {
    const {client,identity}=await getVerifiedServerContext();
    if(identity.status!=="authenticated")return Response.json({error:identity.status==="error"?"AUTH_SERVICE_UNAVAILABLE":"AUTHENTICATION_REQUIRED"},{status:identity.status==="error"?503:401,headers});
    if(!forecastPreparationEvidence)return Response.json({error:"TRUSTED_SCHEMA_AND_BUSINESS_RULES_REQUIRED",liveForecastEnabled:false},{status:422,headers});
    const now=new Date(), query=new URL(request.url).searchParams;
    const cutoff=query.get("cutoff")??liveObservationCutoff(now).completeWeeksThrough;
    const result=await prepareAuthenticatedForecastData({request:{mode:"live",asOfDate:cutoff,historyStart:query.get("historyStart")??""},
      today:bangkokToday(now),client:client as unknown as ReadClient & {auth:Pick<AuthPort,"getUser">},
      evidence:forecastPreparationEvidence,signal:AbortSignal.any([request.signal,AbortSignal.timeout(45000)])});
    if(!result.validation.forecastSourcesReady)return Response.json(result,{status:422,headers});
    const data=exportPreparation({...result,mode:"live"},cutoff,now);
    const payload={...data,provenance:{snapshot:forecastPreparationEvidence.snapshot,
      coverage:forecastPreparationEvidence.coverage,rulesReference:forecastPreparationEvidence.reference}};
    const serialized=JSON.stringify(payload);
    return new Response(serialized,{headers:{...headers,"Content-Type":"application/json",
      "Content-Disposition":'attachment; filename="supabase-preparation-'+cutoff+'.json"',
      "X-Content-SHA256":createHash("sha256").update(serialized).digest("hex")}});
  }catch{return Response.json({error:"REAL_DATA_EXPORT_BLOCKED",liveForecastEnabled:false},{status:422,headers});}
}
