"use client";
import {useState} from 'react';
import {Panel} from '@/components/ui';
export function MLSupplementExport(){
 const [pending,setPending]=useState(false),[result,setResult]=useState<string>();
 async function read(){if(pending)return;setPending(true);setResult(undefined);try{const response=await fetch('/api/forecast-data/supplement/',{method:'POST',credentials:'same-origin'});const result=await response.json();setResult(JSON.stringify(result,null,2));}catch{setResult('Supplement request failed. No Demo data substituted.');}finally{setPending(false);}}
 return <Panel title="Supabase ML evidence" description="Authenticated read-only supplemental export. Reuses the existing 196,547-row POS extraction; does not train or write database rows."><button className="button" type="button" disabled={pending} onClick={()=>void read()}>{pending?'Reading missing evidence...':'Read missing Menu / invoice / status evidence'}</button>{result&&<pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{result}</pre>}</Panel>;
}
