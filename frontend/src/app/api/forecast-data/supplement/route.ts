import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {getSupabasePublicConfig} from '../../../../lib/supabase-config';
import {getVerifiedServerContext} from '../../../../lib/supabase-server';
import {readSupplement,supplementParentRun} from '../../../../features/sophie-ai-experiment/mlSupplementEvidence';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 const headers={'Cache-Control':'private, no-store'};
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'SAME_ORIGIN_REQUIRED'},{status:403,headers});
 try{
  const {client,identity}=await getVerifiedServerContext();if(identity.status!=='authenticated')return Response.json({error:'AUTHENTICATION_REQUIRED'},{status:401,headers});
  const schemaColumns:Record<string,string[]>={};
  try{const {data}=await client.auth.getSession();if(data.session){const {url,key}=getSupabasePublicConfig();const response=await fetch(new URL('/rest/v1/',url),{headers:{apikey:key,Authorization:'Bearer '+data.session.access_token,Accept:'application/openapi+json'},cache:'no-store',signal:AbortSignal.timeout(10000)});if(response.ok){const document=await response.json();for(const table of ['Promotion','Festival_Calendar','Promotion_Archive','Promo_Archive_Items']){const columns=document.definitions?.[table]?.properties;if(columns)schemaColumns[table]=Object.keys(columns);}}}}catch{/* Missing schema metadata never authorizes guessed context columns. */}
  const result=await readSupplement(client,AbortSignal.any([request.signal,AbortSignal.timeout(180000)]),schemaColumns);
  const runId=randomUUID(),directory=path.resolve(process.cwd(),'tmp','supabase-supplement',supplementParentRun,runId);
  await mkdir(directory,{recursive:true});const hashes:Record<string,string>={};
  for(const [table,rows] of Object.entries(result.tables)){const content=JSON.stringify(rows);await writeFile(path.join(directory,table+'.raw.json'),content,{flag:'wx'});hashes[table]=createHash('sha256').update(content).digest('hex');}
  const manifest={schemaVersion:1,runId,parentRunId:supplementParentRun,source:'authenticated_supabase',project:'hgzmglxmismrwvolvrpk',timezone:'Asia/Bangkok',extractedAt:new Date().toISOString(),reports:result.reports,invoiceSynchronization:result.invoiceSynchronization,schemaColumns,hashes,trainingReady:false,liveEnabled:false,sourceRevisionVerified:false};
  await writeFile(path.join(directory,'manifest.json'),JSON.stringify(manifest,null,2),{flag:'wx'});
  return Response.json({...manifest,localDirectory:directory},{headers});
 }catch{return Response.json({error:'SUPPLEMENT_EXTRACTION_FAILED'},{status:503,headers});}
}
