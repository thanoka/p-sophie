import "server-only";
import {readFile} from "node:fs/promises";
import path from "node:path";
import {createHash} from "node:crypto";
import {getVerifiedServerContext} from "./supabase-server";
import {prepareLocalLiveCandidate,type LocalLiveCandidate} from "../features/sophie-ai-experiment/liveCandidateIntegration";
/** Server-only review provider. No route/UI is enabled and no model enters Browser. */
export async function inspectAuthenticatedLiveCandidate() {
  const {identity}=await getVerifiedServerContext();
  if(identity.status!=="authenticated")return {status:"authentication_required" as const,liveEnabled:false as const};
  try {
    const pointer=JSON.parse(await readFile(path.resolve(process.cwd(),"tmp","live-model-candidate.json"),"utf8")) as {folder:string;bundleSha256:string};
    if(!/^[A-Za-z0-9_-]{1,100}$/.test(pointer.folder)||! /^[a-f0-9]{64}$/.test(pointer.bundleSha256))throw Error();
    const bytes=await readFile(path.resolve(process.cwd(),"..","tmp","live-ml",pointer.folder,"candidate_bundle.json"));
    if(bytes.length>25000000 || createHash("sha256").update(bytes).digest("hex")!==pointer.bundleSha256)throw Error();
    const bundle=JSON.parse(bytes.toString("utf8")) as LocalLiveCandidate;
    if(bundle.verifiedOwnerId!==identity.user.id)throw Error();
    const result=prepareLocalLiveCandidate(bundle,"th",new Date().toISOString());
    return {status:"activation_blocked" as const,liveEnabled:false as const,runId:result.forecast.run.runId,
      forecastRows:result.forecast.forecasts.length,blockers:result.activationBlockers,
      adviceStatus:result.advice?.status??"blocked"};
  } catch {return {status:"candidate_unavailable" as const,liveEnabled:false as const};}
}
