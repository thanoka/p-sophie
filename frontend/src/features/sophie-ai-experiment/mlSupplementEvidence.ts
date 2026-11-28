import {numeric} from './supabaseDataAdapter';
import type {SupabaseClient} from '@supabase/supabase-js';
export const supplementParentRun='ea1013be-9dc6-4eeb-a982-bed9363d18b4';
const requests=[
 {table:'Menu',columns:'SKU_ID,Status,Available_From,Available_Through',key:'SKU_ID'},
 {table:'sales_pos_invoices',columns:'id,invoice_key,sold_at',key:'id'},
 {table:'sales_pos_lines',columns:'id,invoice_id,sold_at,payload',key:'id'},
 {table:'Promotion_Items',columns:'Promotion_ID,Menu_SKU_ID,Qty_Required,Rule',key:null},
] as const;
export async function readSupplement(client:SupabaseClient,signal:AbortSignal,schemaColumns:Record<string,string[]>={}){
 const extra:{table:string;columns:string;key:null}[]=[];
 for(const table of ['Promotion','Festival_Calendar','Promotion_Archive','Promo_Archive_Items']){const actual=schemaColumns[table]??[];const candidates=actual.filter(name=>/known.?on|announc|created.?at/i.test(name));const base=['Promotion_Archive','Promo_Archive_Items'].includes(table)?actual.filter(name=>['Promotion_ID','Menu_SKU_ID','Start_Date','Expired_Date','Promotion_Type','Discount_Value'].includes(name)):[];const keys=actual.filter(name=>['Promotion_ID','Festival'].includes(name));const columns=[...new Set([...keys,...base,...candidates])];if(columns.length && (base.length||candidates.length))extra.push({table,columns:columns.map(name=>'"'+name.replaceAll('"','""')+'"').join(','),key:null});}

 const reports:Record<string,unknown>[]=[];const tables:Record<string,Record<string,unknown>[]>={};
 for(const source of [...requests,...extra]){try{
  const before=await client.from(source.table).select('*',{head:true,count:'exact'}).abortSignal(signal);
  if(before.error)throw before.error;if(before.count===null||before.count>50000)throw Error('BOUNDED_VISIBLE_COUNT_REQUIRED');
  const rows:Record<string,unknown>[]=[];let cursor:string|undefined;const ids=new Set<string>();
  for(let page=0;page<101;page++){
   let query=client.from(source.table).select(source.columns,{count:'exact'});
   if(source.key){query=query.order(source.key);if(cursor)query=query.gt(source.key,cursor);}
   const response=await query.range(0,499).abortSignal(signal);
   if(response.error)throw response.error;if(!Array.isArray(response.data))throw Error('INVALID_DATA');
   const batch=response.data as unknown as Record<string,unknown>[];
   for(const row of batch){if(source.key){const key=row[source.key];if(typeof key!=='string'||ids.has(key))throw Error('DUPLICATE_OR_MISSING_KEY');ids.add(key);}}
   rows.push(...batch);if(source.key&&batch.length)cursor=String(batch.at(-1)![source.key]);
   if(!source.key||batch.length<500)break;
  }
  const after=await client.from(source.table).select('*',{head:true,count:'exact'}).abortSignal(signal);
  if(after.error)throw after.error;
  const complete=before.count===rows.length&&after.count===before.count;
  if(source.table==='sales_pos_lines')for(const row of rows){const payload=row.payload as Record<string,unknown>|null;row.payload=payload?Object.fromEntries(['id','soldAt','menuId','quantity','unitPrice','discount','promotionId','status','channel','knownOn'].filter(key=>Object.hasOwn(payload,key)).map(key=>[key,payload[key]])):null;}
  tables[source.table]=rows;
  reports.push({table:source.table,rows:rows.length,visibleCount:before.count,complete,uniqueDataKeyChecked:source.key,declaredSchemaSource:'integrated_teammate_migrations_and_owner_Menu_PK',deployedConstraintsVerified:false,blocker:complete?null:'INCOMPLETE_SUPPLEMENT_REQUIRES_SCHEMA_KEY_EVIDENCE'});
 }catch(cause){const code=(cause as {code?:string}).code;reports.push({table:source.table,status:code==='42501'?'permission_denied':code==='PGRST205'?'schema_missing':'read_failed',complete:false});}}
 // Reconcile ONLY the newly linked invoice keys, never reread all POS or append both sources.
 const bills=tables.sales_pos_invoices??[],linked=[...new Set(bills.map(row=>row.invoice_key).filter((id):id is string=>typeof id==='string'))];
 const mirrored:Record<string,unknown>[]=[];
 try{for(let start=0;start<linked.length;start+=5){const response=await client.from('POS').select('Invoice_Key,Menu_SKU_ID,Quantity,Order_DateTime',{count:'exact'}).in('Invoice_Key',linked.slice(start,start+5)).range(0,999).abortSignal(signal);if(response.error)throw response.error;if(!response.data||response.count!==response.data.length)throw Error('INCOMPLETE_MIRROR_READ');mirrored.push(...response.data);}
 tables.POS_linkage=mirrored;reports.push({table:'POS_linkage',rows:mirrored.length,complete:true,purpose:'invoice_key_targeted_reconciliation_only'});
 }catch{reports.push({table:'POS_linkage',complete:false,status:'read_failed'});}
 return {reports,tables,invoiceSynchronization:reconcileInvoiceMirror(tables,reports),schemaColumns,trainingReady:false,liveEnabled:false,combinedSalesSources:false,sourceRevisionVerified:false};
}

/** Compare exported invoice-linked lines with public.POS; never append the two sources. */
export function reconcileInvoiceMirror(tables:Record<string,Record<string,unknown>[]>,reports:Record<string,unknown>[]){
 const bills=tables.sales_pos_invoices??[],lines=tables.sales_pos_lines??[],mirror=tables.POS_linkage??[];
 const errors:string[]=[];const invoice=new Map<string,string>(),expected=new Map<string,number>(),actual=new Map<string,number>();
 for(const bill of bills){if(typeof bill.id!=='string'||typeof bill.invoice_key!=='string'){errors.push('UNFINALIZED_OR_INVALID_INVOICE');continue;}if([...invoice.values()].includes(bill.invoice_key))errors.push('DUPLICATE_INVOICE_KEY');invoice.set(bill.id,bill.invoice_key);}
 let linked=0,standalone=0;
 for(const line of lines){if(line.invoice_id===null){standalone++;continue;}linked++;const payload=line.payload as Record<string,unknown>|null;
  const receipt=invoice.get(String(line.invoice_id));if(!receipt||!payload||payload.status!=='paid'||typeof payload.menuId!=='string'){errors.push('UNVERIFIED_LINKED_LINE');continue;}
  try{const qty=numeric(payload.quantity);if(qty===null||qty<=0||!Number.isSafeInteger(qty))throw Error();const key=JSON.stringify([receipt,payload.menuId]);expected.set(key,(expected.get(key)??0)+qty);}catch{errors.push('INVALID_LINE_QUANTITY');}
 }
 for(const row of mirror){try{const qty=numeric(row.Quantity),key=JSON.stringify([row.Invoice_Key,row.Menu_SKU_ID]);if(qty===null||qty<0||actual.has(key))throw Error();actual.set(key,qty);}catch{errors.push('INVALID_OR_DUPLICATE_POS_MIRROR');}}
 for(const [key,qty] of expected)if(actual.get(key)!==qty)errors.push('POS_QUANTITY_MIRROR_MISMATCH');
 for(const key of actual.keys())if(!expected.has(key))errors.push('UNEXPLAINED_POS_MIRROR_ROW');
 const complete=['sales_pos_invoices','sales_pos_lines','POS_linkage'].every(table=>reports.some(report=>report.table===table&&report.complete===true));
 return {scope:'exported_invoice_linkage_only',invoices:bills.length,linkedLines:linked,standaloneLines:standalone,comparedSkuInvoiceRows:expected.size,verified:complete&&expected.size>0&&!errors.length,errors:[...new Set(errors)],legacyQuantitySemanticsVerified:false,combineSourcesAllowed:false};
}
