import {purchaseDocumentKey,type DemoPurchaseOrder,type PurchaseDraft,type PurchaseRows} from './purchaseDraft';
import type {Analysis} from './adviceEngine';
import {normalizeUnit} from './supabaseDataAdapter';
export const demoPurchaseDocumentsKey='stocksophie-purchase-documents-demo-v1';
export function workspacePurchaseAdviceId(version:string,ingredientId:string){return JSON.stringify(['demo',version,'purchase',ingredientId]);}
export function validateDemoDocuments(value:unknown):DemoPurchaseOrder[]{
 if(!Array.isArray(value))throw new Error('Invalid Demo purchase storage. Existing data was not overwritten.');
 const ids=new Set<string>();
 for(const row of value){
  const d=row as DemoPurchaseOrder;
  if(!d || typeof d.id!=='string'||!d.id.startsWith('DEMO-PO-')||ids.has(d.id)||(d.mode!==undefined&&d.mode!=='demo')||typeof d.sourceVersion!=='string'||!d.sourceVersion||typeof d.selectionKey!=='string'||typeof d.issuedAt!=='string'||!Number.isFinite(Date.parse(d.issuedAt))||!Array.isArray(d.lines)||!d.lines.length||!Number.isFinite(d.total)||d.total<0||!Number.isFinite(d.horizon)||!['store','stockAsOf','from','to','note'].every(k=>typeof (d as unknown as Record<string,unknown>)[k]==='string'))throw new Error('Invalid Demo purchase storage. Existing data was not overwritten.');
  if(d.cancelledAt && !Number.isFinite(Date.parse(d.cancelledAt)))throw new Error('Invalid cancellation time');
  const items=new Set<string>();
  for(const line of d.lines){if(!line||typeof line.ingredientId!=='string'||items.has(line.ingredientId)||typeof line.unit!=='string'||!line.unit||!Number.isFinite(line.quantity)||line.quantity<=0||!Number.isFinite(line.unitCost)||line.unitCost<0||!Number.isFinite(line.lineTotal)||line.lineTotal<0)throw new Error('Invalid Demo document line');items.add(line.ingredientId);}
  ids.add(d.id);
 }
 return value as DemoPurchaseOrder[];
}
/** Documents reserve only Demo planning quantities. They never establish a real PO. */
export function demoDocumentCoverage(documents:readonly DemoPurchaseOrder[],version:string,id:string,unit:string,recommended:number){
 const references:string[]=[];let documented=0,requiresReview=false;
 for(const document of documents){
  if(document.cancelledAt)continue;
  const line=document.lines.find(l=>l.ingredientId===id);if(!line)continue;
  if(document.sourceVersion!==version){requiresReview=true;continue;}
  if(normalizeUnit(line.unit)!==normalizeUnit(unit)){requiresReview=true;continue;}
  documented+=line.quantity;references.push(document.id);
 }
 return {adviceId:workspacePurchaseAdviceId(version,id),mode:'demo' as const,documented,realOrdered:0,remaining:Math.max(0,recommended-documented),references,requiresReview};
}
export function applyDemoDocumentCoverage(analysis:Analysis,rows:PurchaseRows,documents:readonly DemoPurchaseOrder[],version:string):PurchaseRows {
 return Object.fromEntries(Object.entries(rows).map(([id,row])=>{
  const item=analysis.stock.find(i=>i.id===id);if(!item)return [id,row];
  const coverage=demoDocumentCoverage(documents,version,id,item.unit,item.orderQuantity);
  return [id,{...row,selected:row.selected&&coverage.remaining>0&&!coverage.requiresReview,quantity:coverage.documented>0?String(Math.min(Number(row.quantity),coverage.remaining)):row.quantity}];
 }));
}
export function issueDemoPurchase(existing:readonly DemoPurchaseOrder[],draft:PurchaseDraft,options:{id:string;issuedAt:string;issuanceKey:string},analysis:Analysis){
 const prior=existing.find(d=>d.issuanceKey===options.issuanceKey);
 if(prior){if(purchaseDocumentKey(prior)!==purchaseDocumentKey(draft))throw new Error('Demo issuance idempotency conflict');return {documents:[...existing],document:prior};}
 if(!options.id.startsWith('DEMO-PO-')||!options.issuanceKey||!Number.isFinite(Date.parse(options.issuedAt)))throw new Error('Invalid Demo issuance');
 for(const line of draft.lines){const item=analysis.stock.find(i=>i.id===line.ingredientId);if(!item)throw new Error('Missing current advice');const coverage=demoDocumentCoverage(existing,draft.sourceVersion,line.ingredientId,line.unit,item.orderQuantity);if(coverage.requiresReview||coverage.remaining<=0||line.quantity>coverage.remaining)throw new Error('Document quantity exceeds remaining advice or needs refresh');}
 const document:DemoPurchaseOrder={...structuredClone(draft),...options,mode:'demo',adviceIds:Object.fromEntries(draft.lines.map(l=>[l.ingredientId,workspacePurchaseAdviceId(draft.sourceVersion,l.ingredientId)]))};
 const documents=validateDemoDocuments([...existing,document]);return {documents,document};
}
export function cancelDemoDocument(existing:readonly DemoPurchaseOrder[],id:string,at:string){
 if(!Number.isFinite(Date.parse(at)))throw new Error('Invalid cancellation time');
 if(!existing.some(d=>d.id===id))throw new Error('Unknown Demo document');
 return existing.map(d=>d.id===id&&!d.cancelledAt?{...d,cancelledAt:at}:d);
}

export async function updateStoredDemoDocuments<T>(storage:Pick<Storage,'getItem'|'setItem'>,lock:(operation:()=>NoInfer<T>)=>Promise<NoInfer<T>>,update:(existing:DemoPurchaseOrder[])=>{documents:DemoPurchaseOrder[];result:T}):Promise<T>{
 return lock(()=>{const raw=storage.getItem(demoPurchaseDocumentsKey);const existing=raw?validateDemoDocuments(JSON.parse(raw)):[];const next=update(existing);storage.setItem(demoPurchaseDocumentsKey,JSON.stringify(validateDemoDocuments(next.documents)));return next.result;});
}
