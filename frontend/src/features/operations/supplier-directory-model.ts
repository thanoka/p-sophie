import {numeric,normalizeUnit} from '../sophie-ai-experiment/supabaseDataAdapter';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {SupplierRow,IngredientOption,SupplierItem} from './production';
import type {LiveSupplier} from './purchasing/data';
import type {SupplierDetailsData} from './purchasing/live-suppliers';
export type IngredientTerms = {SKU_ID:string;Base_Unit:string|null;Buy_Unit:string|null;Min_Order_Purchase_Units:number|null;Lead_Time_Days:number|null};
export type SupplierEntry = {key:string;name:string;contact:string;active:boolean|null;supplier?:SupplierRow;details:SupplierDetailsData;ambiguous:boolean};
function term(value:unknown) {try{const result=numeric(value);return result!==null && result>=0?result:null;}catch{return null;}}
function unit(value:unknown) {try{return normalizeUnit(value);}catch{return undefined;}}
export const supplierNameKey = (name:string)=>name.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en');
export function reconcileSupplierDirectory(suppliers:SupplierRow[],items:SupplierItem[],ingredients:IngredientOption[],legacy:LiveSupplier[],terms:IngredientTerms[]):SupplierEntry[] {
 const opNames=new Map<string,SupplierRow[]>();
 for(const row of suppliers){const key=supplierNameKey(row.name);opNames.set(key,[...(opNames.get(key)??[]),row]);}
 const legacyByName=new Map<string,LiveSupplier[]>();
 for(const row of legacy){const key=supplierNameKey(row.name);legacyByName.set(key,[...(legacyByName.get(key)??[]),row]);}
 const consumedLegacy=new Set<string>();
 const rows:SupplierEntry[]=suppliers.map(supplier=>{
  const key=supplierNameKey(supplier.name),matches=legacyByName.get(key)??[],ambiguous=opNames.get(key)!.length!==1 || matches.length>1;
  const supplies:SupplierDetailsData['supplies']=items.filter(item=>item.supplier_id===supplier.id && item.active).map(item=>{
   const sku=ingredients.find(i=>i.sku_id===item.sku_id),meta=terms.find(t=>t.SKU_ID===item.sku_id);
   return {supply:sku?.sku_name??item.sku_id,unit:unit(sku?.unit),minimumOrder:term(meta?.Min_Order_Purchase_Units),minimumOrderUnit:unit(meta?.Buy_Unit),leadTime:term(meta?.Lead_Time_Days)};
  });
  const seedMatch=!ambiguous&&matches.length===1&&matches[0].name.trim()===supplier.name;
  if(seedMatch)consumedLegacy.add(key);
  if(seedMatch) for(const detail of matches[0].supplies) {
   if(!supplies.some(item=>supplierNameKey(item.supply)===supplierNameKey(detail.supply))) supplies.push({...detail});
  }
  return {key:supplier.id,name:supplier.name,contact:supplier.contact,active:supplier.active,supplier,ambiguous,details:{name:supplier.name,origin:'supabase',supplies}};
 });
 for(const [key,matches] of legacyByName)if(!consumedLegacy.has(key)){
  rows.push({key:'legacy:'+key,name:matches[0].name,contact:'',active:null,ambiguous:matches.length>1||opNames.has(key),details:{name:matches[0].name,origin:'supabase',supplies:matches.flatMap(s=>s.supplies)}});
 }
 return rows.sort((a,b)=>a.name.localeCompare(b.name));
}

/** Read all visible terms using the confirmed SKU primary key, without unit conversion. */
export async function loadSupplierTerms(client:SupabaseClient,signal:AbortSignal):Promise<IngredientTerms[]> {
 const rows:IngredientTerms[]=[];let count:number|null=null;
 for(let offset=0;;offset+=500){
  const result=await client.from('SKU_Master').select('SKU_ID,Base_Unit,Buy_Unit,Min_Order_Purchase_Units,Lead_Time_Days',{count:offset===0?'exact':undefined}).order('SKU_ID').range(offset,offset+499).abortSignal(signal).returns<IngredientTerms[]>();
  if(result.error)throw result.error;
  count??=result.count;
  if(count===null || !Array.isArray(result.data) || (!result.data.length && offset<count))throw new Error('Incomplete ingredient terms.');
  rows.push(...result.data);
  if(rows.length>count || new Set(rows.map(row=>row.SKU_ID)).size!==rows.length)throw new Error('Duplicate or inconsistent ingredient terms.');
  if(rows.length===count)return rows;
 }
}

/** No name-only authorization or dependency inference may enable a hard delete. */
export function supplierDeleteReason(row:SupplierEntry,orders:readonly {supplier_id:string}[]){
 if(!row.supplier)return 'Legacy Supplier has no immutable operational ID mapping; deletion by supplier name is not supported.';
 if(row.ambiguous)return 'Supplier identity is ambiguous; hard deletion is unsafe.';
 if(orders.some(order=>order.supplier_id===row.supplier!.id))return 'Referenced by purchase orders and receipt history; deactivate this supplier instead.';
 return 'No verified supplier-delete RPC is deployed. Deactivate instead; no historical records will be removed.';
}
