export type OperationsCapabilities = { verified: boolean; canWrite: boolean; role: string | null; reason: string; canDeleteSupplier: false };
export const blockedOperations: OperationsCapabilities = {verified:false,canWrite:false,role:null,reason:"Authenticated Operations capability verification is required.",canDeleteSupplier:false};
/** OpenAPI is read with the verified user's JWT. No mutation is probed. */
export function inspectOperationsCapabilities(document: unknown, role: unknown): OperationsCapabilities {
  const doc = document as {paths?: Record<string,{post?:{parameters?:{in?:string;schema?:{properties?:Record<string,unknown>}}[]}}>};
  const args = doc?.paths?.['/rpc/operations_command']?.post?.parameters?.find(p=>p.in==='body')?.schema?.properties;
  const exposed = !!args && ['request_id','action','details'].every(key=>Object.hasOwn(args,key));
  const verified = exposed && ['viewer','operator','pos'].includes(String(role));
  return {verified,canWrite:verified && role==='operator',role:typeof role==='string'?role:null,canDeleteSupplier:false,
    reason:!exposed?'The Operations command RPC is not exposed to this authenticated session.':role!=='operator'?'Operations operator permission is required.':'Operations command is exposed; database authorization is enforced on every save.'};
}
