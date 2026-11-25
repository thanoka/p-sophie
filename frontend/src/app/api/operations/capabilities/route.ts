import { getVerifiedServerContext } from "../../../../lib/supabase-server";
import { getSupabasePublicConfig } from "../../../../lib/supabase-config";
import { blockedOperations, inspectOperationsCapabilities } from "../../../../features/operations/operations-capabilities";
export const dynamic = "force-dynamic";
export async function GET() {
  const headers = {"Cache-Control":"private, no-store"};
  try {
    const {client,identity} = await getVerifiedServerContext();
    if(identity.status !== 'authenticated') return Response.json({...blockedOperations,error:'AUTHENTICATION_REQUIRED'},{status:401,headers});
    const [{data:role,error},{data:sessionData,error:sessionError}] = await Promise.all([client.rpc('operations_role'),client.auth.getSession()]);
    if(error || sessionError || !sessionData.session) return Response.json({...blockedOperations,reason:'Operations permissions could not be verified.'},{status:403,headers});
    const {url,key} = getSupabasePublicConfig();
    const response = await fetch(new URL('/rest/v1/',url),{headers:{apikey:key,Authorization:`Bearer ${sessionData.session.access_token}`,Accept:'application/openapi+json'},cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!response.ok) return Response.json({...blockedOperations,role,reason:'Authenticated RPC metadata is unavailable; Live writes remain disabled.'},{status:503,headers});
    return Response.json(inspectOperationsCapabilities(await response.json(),role),{headers});
  } catch { return Response.json({...blockedOperations,reason:'Operations capability verification is unavailable.'},{status:503,headers}); }
}
