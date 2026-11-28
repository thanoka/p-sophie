import type {SupabaseClient} from '@supabase/supabase-js';
import {writeOperation,type OperationAction} from './production';
import type {OperationsCapabilities} from './operations-capabilities';
export async function verifyCurrentOperations():Promise<OperationsCapabilities> {
 const response=await fetch('/api/operations/capabilities/',{cache:'no-store'});
 if(!response.ok)throw new Error('Live write permission could not be verified.');
 return response.json();
}
/** No optimistic persistence: only a confirmed RPC result is treated as saved. */
export async function writeVerifiedOperation(client:SupabaseClient,requestId:string,action:OperationAction,details:Record<string,string|boolean>,verify:()=>Promise<OperationsCapabilities>=verifyCurrentOperations) {
 const capability=await verify();
 if(capability.verified!==true || capability.canWrite!==true || capability.role!=='operator')throw new Error('Live write permission could not be verified.');
 await writeOperation(client,requestId,action,details);
}
