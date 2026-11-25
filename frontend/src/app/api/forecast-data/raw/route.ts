import { mkdir,writeFile } from "node:fs/promises";
import path from "node:path";
import { liveObservationCutoff } from "../../../../features/sophie-ai-experiment/realDataPreparationExport";
import { randomUUID,createHash } from "node:crypto";
import { getVerifiedServerContext } from "../../../../lib/supabase-server";
import { readVerifiedRawTable,rawTables } from "../../../../features/sophie-ai-experiment/rawSupabaseExtraction";
import type { ReadClient } from "../../../../features/sophie-ai-experiment/supabaseForecastRepository";
export const dynamic="force-dynamic";
export async function POST(request:Request){
  const headers={"Cache-Control":"private, no-store"};
  // This local extraction writes files only; database source remains read-only.
  if(request.headers.get("origin")!==new URL(request.url).origin)return Response.json({error:"SAME_ORIGIN_REQUIRED"},{status:403,headers});
  try{
    const {client,identity}=await getVerifiedServerContext();
    if(identity.status!=="authenticated")return Response.json({error:"AUTHENTICATION_REQUIRED"},{status:401,headers});
    const runId=randomUUID(), startedAt=new Date().toISOString();
    const directory=path.resolve(process.cwd(),"tmp","supabase-raw",runId);
    await mkdir(directory,{recursive:true});
    const reports=[];
    for(const table of rawTables){
      try{
        const today = liveObservationCutoff(new Date()).today;
        const result=await readVerifiedRawTable(client as unknown as ReadClient,table,AbortSignal.any([request.signal,AbortSignal.timeout(240000)]),today);
        const serialized=JSON.stringify(result.raw);
        const filename=table+".raw.json";
        await writeFile(path.join(directory,filename),serialized,{flag:"wx"});
        const {raw,...summary}=result;
        reports.push({...summary,file:filename,sha256:createHash("sha256").update(serialized).digest("hex")});
      }catch{reports.push({table,error:"READ_FAILED",trainingReady:false});}
    }
    const manifest={schemaVersion:1,runId,startedAt,finishedAt:new Date().toISOString(),
      source:"authenticated_supabase",project:"hgzmglxmismrwvolvrpk",timezone:"Asia/Bangkok",
      extractionCutoffApplied:false,sourceRevision:"unverified",crossTableSnapshotConsistent:false,
      purpose:"verified_keyset_raw_extraction",trainingReady:false,reports};
    await writeFile(path.join(directory,"manifest.json"),JSON.stringify(manifest,null,2),{flag:"wx"});
    return Response.json({...manifest,localDirectory:directory},{headers});
  }catch{return Response.json({error:"RAW_EXTRACTION_FAILED"},{status:503,headers});}
}
