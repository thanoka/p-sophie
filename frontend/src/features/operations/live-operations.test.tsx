import test from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import type {SupabaseClient} from '@supabase/supabase-js';
import {applyDemoDocumentCoverage,demoDocumentCoverage,issueDemoPurchase,cancelDemoDocument,validateDemoDocuments,updateStoredDemoDocuments,demoPurchaseDocumentsKey} from '../sophie-ai-experiment/purchaseDocumentLifecycle';
import {initialPurchaseRows,preparePurchaseDraft} from '../sophie-ai-experiment/purchaseDraft';
import {analyzeSnapshot} from '../sophie-ai-experiment/adviceEngine';
import {buildWorkspaceSnapshot} from '../sophie-ai-experiment/sharedSnapshot';
import fixture from '../../data/demo.json';
import {LanguageProvider} from '../../lib/language';
import {CalendarDatePicker,calendarDays,displayCalendarDay,validCalendarDay} from '../../components/calendar-date-picker';
import {storageZone,inventoryReadError} from './inventory/storage-zone';
import {canManageStock, loadStockConfirmations, loadStockSnapshot} from './inventory/data';
import {AddStockSkuButton} from './inventory/daily-stock-dialogs';
import {DailyStock} from './inventory/daily-stock';
import {LiveStockDashboard} from './live-stock-dashboard';
import {readPurchaseReceipts} from './production';
import {purchaseRecord,purchaseRecordPdfDefinition} from './purchasing/purchase-record-document';
import {PurchaseRecordDetails,PurchaseRecordsDialog} from './purchasing/purchase-records-dialog';
import thai from '../../lib/thai.json';
import path from 'node:path';
import {OperationEditor} from './production-operations';
import {SupplierManagement} from './supplier-management';
import {SupplierIngredientTable} from './purchasing/live-suppliers';
import {reconcileSupplierDirectory,loadSupplierTerms,supplierDeleteReason} from './supplier-directory-model';
import {blockedOperations,operationsCapabilitiesForRole} from './operations-capabilities';
import {writeVerifiedOperation} from './verified-operation';
import {Purchasing} from './purchasing/purchasing';
import {Inventory} from './inventory/inventory';
import {WasteReport} from './waste/waste-report';
import {toSalesState} from '../sales/sales-provider';
import {LiveOverview} from './live-overview';
const client={} as SupabaseClient;import type {readProduction} from './production';

const supplier={id:'supplier-id',name:'Verified supplier',contact:'Office',active:false};
const ingredient={sku_id:'i1',sku_name:'Flour',unit:'kg',unit_cost:2};
const assignment={supplier_id:supplier.id,sku_id:'i1',active:true};
const legacy={name:'  Verified supplier ',description:null,supplies:[{supply:'Salt',minimumOrder:4,leadTime:2}]};
const terms={SKU_ID:'i1',Base_Unit:'kg',Buy_Unit:'bag',Min_Order_Purchase_Units:2,Lead_Time_Days:3};
const enabled=operationsCapabilitiesForRole('operator');
const data:NonNullable<Awaited<ReturnType<typeof readProduction>>>={role:'operator',ingredients:[ingredient],suppliers:[supplier],supplierItems:[assignment],orders:[],lots:[],waste:[],storageTypes:[]};
function render(content:React.ReactNode){return renderToStaticMarkup(<LanguageProvider initialLanguage="en">{content}</LanguageProvider>);}

test('Live defaults do not mount operational sample summaries or records',()=>{
 for(const component of [<Purchasing/>,<Inventory/>,<WasteReport/>,<LiveOverview/>]){
  const html=render(component);
  assert.doesNotMatch(html,/Active demo suppliers|Demo summary cards|Purchase recommendations|Heritage Meats|Add demo|Sample operational data/);
  assert.match(html,/Supabase|SUPABASE/);
 }
});

test('one supplier table exposes all row actions; unsupported writes stay disabled',()=>{
 const html=render(<SupplierManagement client={client} data={data} capabilities={blockedOperations} onManage={()=>{}} onToggle={()=>{}}/>);
 assert.equal((html.match(/<table>/g)??[]).length,1);
 for(const label of ['Ingredient details','Manage','Activate','Delete'])assert.ok(html.includes(label));
 assert.equal((html.match(/disabled=""/g)??[]).length,3);
 assert.match(html,/Inactive/);assert.doesNotMatch(html,/Browser-local|DEMO|Heritage Meats/);
});

test('verified operator can manage and toggle while Delete remains disabled',()=>{
 const html=render(<SupplierManagement client={client} data={data} capabilities={enabled} onManage={()=>{}} onToggle={()=>{}}/>);
 assert.equal((html.match(/disabled=""/g)??[]).length,1);
 assert.match(html,/No verified supplier-delete RPC/);
});

test('teammate exact trimmed seed name is reconciled without creating a second supplier',()=>{
 const before=JSON.stringify({supplier,legacy,terms});
 const rows=reconcileSupplierDirectory([supplier],[assignment],[ingredient],[legacy],[terms]);
 assert.equal(rows.length,1);assert.equal(rows[0].key,supplier.id);assert.equal(rows[0].active,false);
 assert.deepEqual(rows[0].details.supplies.map(s=>s.supply),['Flour','Salt']);
 assert.equal(rows[0].details.supplies[0].minimumOrder,2);
 assert.equal(rows[0].details.supplies[0].minimumOrderUnit,'bag');
 assert.equal(JSON.stringify({supplier,legacy,terms}),before);
});

test('unmatched legacy status remains unknown; ambiguous identities are not silently joined',()=>{
 const legacyOnly=reconcileSupplierDirectory([],[],[],[legacy],[]);
 assert.equal(legacyOnly[0].active,null);assert.equal(legacyOnly[0].contact,'');assert.equal(legacyOnly[0].supplier,undefined);
 const duplicate={...supplier,id:'second-id'};
 const rows=reconcileSupplierDirectory([supplier,duplicate],[assignment],[ingredient],[legacy],[]);
 assert.equal(rows.length,3);assert.ok(rows.every(row=>row.ambiguous));
 assert.ok(rows.filter(row=>row.supplier).every(row=>!row.details.supplies.some(s=>s.supply==='Salt')));
 assert.ok(rows.find(row=>!row.supplier)?.details.supplies.some(s=>s.supply==='Salt'));
});

test('MOQ uses its purchase unit; base quantity is never multiplied or substituted',()=>{
 const [row]=reconcileSupplierDirectory([supplier],[assignment],[ingredient],[],[terms]);
 const html=render(<SupplierIngredientTable supplies={row.details.supplies}/>);
 assert.match(html,/2 bag/);assert.doesNotMatch(html,/2 kg|NaN/);
 const unknown=reconcileSupplierDirectory([supplier],[assignment],[ingredient],[],[{...terms,Min_Order_Purchase_Units:Number.NaN,Lead_Time_Days:-1}]);
 assert.equal(unknown[0].details.supplies[0].minimumOrder,null);assert.equal(unknown[0].details.supplies[0].leadTime,null);
});

test('only a verified Operations operator can write',()=>{
 assert.equal(enabled.verified,true);
 assert.equal(enabled.canWrite,true);
 assert.equal(enabled.canDeleteSupplier,false);
 for(const role of ['viewer','pos']) {
  assert.equal(operationsCapabilitiesForRole(role).verified,true);
  assert.equal(operationsCapabilitiesForRole(role).canWrite,false);
 }
 for(const role of [null,'unknown',{role:'operator'}]) {
  const capability=operationsCapabilitiesForRole(role);
  assert.equal(capability.verified,false);
  assert.equal(capability.canWrite,false);
 }
});

test('unverified capability prevents any RPC call',async()=>{
 let calls=0;const mock={rpc:async()=>{calls++;return {error:null};}} as unknown as SupabaseClient;
 await assert.rejects(writeVerifiedOperation(mock,'id','save_supplier',{name:'Name'},async()=>blockedOperations));
 await assert.rejects(writeVerifiedOperation(mock,'id','save_supplier',{name:'Name'},async()=>({...enabled,role:'viewer'})));
 assert.equal(calls,0);
});

test('confirmed mutation reuses the original RPC and stable retry ID; errors never report saved',async()=>{
 const calls:unknown[]=[];const mock={rpc:async(...args:unknown[])=>{calls.push(args);return {error:null};}} as unknown as SupabaseClient;
 const details={supplier_id:supplier.id,name:supplier.name,active:false,contact:supplier.contact};
 for(let i=0;i<2;i++)await writeVerifiedOperation(mock,'stable-id','save_supplier',details,async()=>enabled);
 assert.deepEqual(calls[0],['operations_command',{request_id:'stable-id',action:'save_supplier',details}]);assert.deepEqual(calls[0],calls[1]);
 const failure={code:'42501',message:'permission denied'};
 const denied={rpc:async()=>({error:failure})} as unknown as SupabaseClient;
 await assert.rejects(writeVerifiedOperation(denied,'id','save_supplier',details,async()=>enabled),error=>error===failure);
});

test('ingredient terms read beyond one server page and reject duplicate keys',async()=>{
 const rows=Array.from({length:503},(_,i)=>({...terms,SKU_ID:String(i)}));
 const ranges:unknown[]=[];
 const fake=(duplicate=false)=>({from:()=>({select:()=>({order:()=>({range:(start:number,end:number)=>{ranges.push([start,end]);return {abortSignal:()=>({returns:async()=>({data:duplicate&&start===500?[rows[0],...rows.slice(501)]:rows.slice(start,end+1),count:503,error:null})})};}})})})}) as unknown as SupabaseClient;
 assert.equal((await loadSupplierTerms(fake(),new AbortController().signal)).length,503);
 assert.deepEqual(ranges,[[0,499],[500,999]]);
 await assert.rejects(loadSupplierTerms(fake(true),new AbortController().signal),/Duplicate/);
});

test('live Sales uses only the catalog overhead and never Demo policy thresholds',()=>{
 const state=toSalesState({today:'2026-11-25',overheadMultiplier:1.7,ingredients:[],menu:[],campaigns:[],festivals:[],adjustments:[]});
 assert.equal(state.assumptions.overhead,1.7);
 assert.equal(state.pricingTargetsAvailable,false);
 assert.ok(Number.isNaN(state.assumptions.foodCostLimit));
 assert.ok(Number.isNaN(state.assumptions.minimumPromoMargin));
 assert.deepEqual(state.menu,[]);assert.deepEqual(state.ingredients,[]);
});

test('deactivation opens the existing editor with mandatory confirmation and keeps supplier ID',()=>{
 const html=render(<OperationEditor client={client} data={data} dialog={{action:'save_supplier',supplier:{...supplier,active:true},toggle:true}} onClose={()=>{}} onSaved={()=>{}}/>);
 assert.match(html,/type="checkbox" required=""/);
 assert.match(html,/Confirm deactivation/);
 assert.match(html,/Existing orders and receipts will be retained/);
 assert.match(html,/value="Verified supplier"/);
});


test('both inventory adapters share verified storage aliases; unknown is never classified',()=>{
 for(const value of ['normal temperature',' Normal   Temperature ','dry storage','ambient'])assert.equal(storageZone(value),'Dry');
 for(const value of ['chilled','chiller','refrigerated'])assert.equal(storageZone(value),'Chilled');
 for(const value of ['freeze','frozen','freezer'])assert.equal(storageZone(value),'Frozen');
 for(const value of [null,undefined,'unknown','cold-ish'])assert.equal(storageZone(value),null);
});

test('actual lot shelf uses available quantity and fixed storage mapping without fabricating batches',()=>{
 const lot={id:'real-id',order_id:'order-id',sku_id:'i1',lot_code:'ACTUAL-LOT',received_on:'2025-01-01',expires_on:'2027-01-01',received:10,available:4.25};
 const html=render(<LiveStockDashboard lots={[lot]} ingredients={[ingredient]} storageTypes={[{SKU_ID:'i1',Storage_Type:'normal temperature'}]} controls={null}/>);
 assert.match(html,/1 batch/);assert.match(html,/ACTUAL-LOT/);assert.match(html,/4.25/);
 assert.doesNotMatch(html,/operations_lots/);
 const unknown=render(<LiveStockDashboard lots={[lot]} ingredients={[ingredient]} storageTypes={[]} controls={null}/>);
 assert.match(unknown,/Some storage categories are unknown/);assert.match(unknown,/View unassigned lots/);
});

test('snapshot date filter is exact and does not create lot balances or convert closing stock',async()=>{
 const selected:string[][]=[];
 const stock={SKU_ID:'i1',SKU_Name:'Flour',Base_Unit:'piece',Opening_Stock:10,Stock_In:0,Usage:3,Waste_Usage:0,Closing_Stock:7.123456,FIFO_Batch_ID:null,FIFO_Receipt_Date:null,FIFO_Expiry_Date:null};
 const mock={from:(table:string)=>{const chain={eq:(column:string,value:string)=>{selected.push([column,value]);return chain;},order:()=>chain,abortSignal:()=>({returns:async()=>({data:table==='SKU'?[stock]:[{SKU_ID:'i1',Supplier_Name:'Actual supplier',Storage_Type:'normal temperature'}],count:1,error:null})})};return {select:()=>chain};}} as unknown as SupabaseClient;
 const snapshot=await loadStockSnapshot(mock,'2026-11-23',false,new AbortController().signal);
 assert.deepEqual(selected,[['Date','2026-11-23']]);assert.equal(snapshot?.date,'2026-11-23');
 assert.equal(snapshot?.items[0].closing,7.123456);assert.equal(snapshot?.items[0].unit,'pcs');assert.equal(snapshot?.items[0].zone,'Dry');assert.equal(snapshot?.items[0].fifoBatchId,null);
});

test('calendar supports leap dates, month/year selection, DD/MM/YYYY and future-day disabling',()=>{
 assert.equal(displayCalendarDay('2026-11-23'),'23/11/2026');
 assert.equal(validCalendarDay('2024-02-29'),true);assert.equal(validCalendarDay('2023-02-29'),false);
 assert.equal(calendarDays(2024,1).filter(Boolean).length,29);assert.equal(calendarDays(2023,1).filter(Boolean).length,28);
 const html=render(<CalendarDatePicker label="Stock date" value="2026-11-23" max="2026-11-25" onChange={()=>{}} initialOpen/>);
 assert.match(html,/23\/11\/2026/);assert.match(html,/aria-label="Month"/);assert.match(html,/aria-label="Year \(AD\)"/);
 assert.match(html,/disabled="" aria-label="26\/11\/2026"/);
});

test('permission/setup/network errors remain distinct from an empty source',()=>{
 assert.equal(inventoryReadError({code:'42501'}),'permission');assert.equal(inventoryReadError({status:403}),'permission');
 assert.equal(inventoryReadError({code:'PGRST202'}),'setup');assert.equal(inventoryReadError(new TypeError('offline')),'load');
});

test('real document preserves PO reference, receipt quantities and unknown cost without Demo metadata',()=>{
 const order={id:'actual-po',supplier_id:supplier.id,sku_id:'i1',ordered:10,received:3,created_on:'2026-11-20',expected_on:null,cancelled_at:null,unit_cost:null};
 const before=JSON.stringify(order),record=purchaseRecord(order,[ingredient],[supplier]);
 assert.equal(record.id,'actual-po');assert.equal(record.received,3);assert.equal(record.outstanding,7);assert.equal(record.total,null);
 const html=render(<PurchaseRecordDetails record={record} onBack={()=>{}}/>);
 assert.match(html,/actual-po/);assert.match(html,/Unknown/);assert.match(html,/Download PDF/);
 assert.doesNotMatch(html,/DEMO|Mock stock|Forecast period/);
 assert.equal(JSON.stringify(order),before);
 const list=render(<PurchaseRecordsDialog mode="documents" client={client} data={{...data,orders:[order]}} onClose={()=>{}}/>);
 assert.match(list,/View documents/);assert.match(list,/actual-po/);assert.match(list,/View \/ download/);
});

test('receipt history reads real PO-linked lots and preserves received versus remaining quantity',async()=>{
 const lots=[{id:'receipt',order_id:'po',sku_id:'i1',lot_code:'actual-lot',received_on:'2026-11-23',expires_on:'2026-12-01',received:6,available:2},{id:'opening',order_id:null,sku_id:'i1',lot_code:'opening-lot',received_on:'2026-11-20',expires_on:'2026-12-01',received:5,available:5}];
 const queried:string[]=[];
 const mock={from:(table:string)=>{queried.push(table);return {select:()=>({order:()=>({range:()=>({abortSignal:()=>({returns:async()=>({data:lots,error:null})})})})})};}} as unknown as SupabaseClient;
 const rows=await readPurchaseReceipts(mock,new AbortController().signal);
 assert.deepEqual(queried,['operations_lots']);assert.equal(rows.length,1);assert.equal(rows[0].received,6);assert.equal(rows[0].available,2);
 const denied={from:()=>({select:()=>({order:()=>({range:()=>({abortSignal:()=>({returns:async()=>({data:null,error:{code:'42501'}})})})})})})} as unknown as SupabaseClient;
 await assert.rejects(readPurchaseReceipts(denied,new AbortController().signal),error=>inventoryReadError(error)==='permission');
});

test('real PO document renders an A4 PDF with the existing local Thai font engine',async()=>{
 const pdf=require('pdfmake');
 const regular=path.join(process.cwd(),'public/fonts/NotoSansThai-Regular.ttf'),bold=path.join(process.cwd(),'public/fonts/NotoSansThai-Bold.ttf');
 pdf.addFonts({NotoSansThai:{normal:regular,bold,italics:regular,bolditalics:bold}});
 pdf.setUrlAccessPolicy(()=>false);pdf.setLocalAccessPolicy((filename:string)=>[regular,bold].includes(filename));
 const order={id:'actual-po',supplier_id:supplier.id,sku_id:'i1',ordered:10,received:3,created_on:'2026-11-20',expected_on:null,cancelled_at:null,unit_cost:2};
 const record=purchaseRecord(order,[ingredient],[supplier]);
 const t=(key:string)=>(thai as Record<string,string>)[key]??key;
 const definition=purchaseRecordPdfDefinition(record,t);
 const buffer=await pdf.createPdf(definition).getBuffer();
 assert.equal(buffer.subarray(0,5).toString(),'%PDF-');assert.ok(buffer.length>10000);
 assert.doesNotMatch(JSON.stringify(definition),/DEMO|Mock stock/);assert.equal(record.total,20);
});


function demoPlan(version='scope-1'){
 const analysis=analyzeSnapshot(buildWorkspaceSnapshot(fixture,7));
 const rows=initialPurchaseRows(analysis);
 const draft=preparePurchaseDraft(analysis,rows,fixture.ingredients,{version,store:fixture.profile.store,from:'2026-07-01',to:'2026-07-07',note:''});
 return {analysis,rows,draft};
}
const issuedAt='2026-11-25T06:00:00Z';
test('issued Demo quantities cover the recommendations in the shared planning state, never real orders',()=>{
 const {analysis,rows,draft}=demoPlan();
 const result=issueDemoPurchase([],draft,{id:'DEMO-PO-full',issuedAt,issuanceKey:'full'},analysis);
 const next=applyDemoDocumentCoverage(analysis,rows,result.documents,'scope-1');
 assert.equal(Object.values(next).filter(row=>row.selected).length,0);
 for(const line of draft.lines){
  const cover=demoDocumentCoverage(result.documents,'scope-1',line.ingredientId,line.unit,line.recommended);
  assert.equal(cover.remaining,0);assert.equal(cover.realOrdered,0);assert.deepEqual(cover.references,['DEMO-PO-full']);
  assert.equal(result.document.adviceIds?.[line.ingredientId],cover.adviceId);
 }
 assert.equal(result.document.mode,'demo');
});

test('partial documents retain only remaining quantity; same token replays and over-coverage is blocked',()=>{
 const {analysis,draft}=demoPlan(),line=draft.lines[0];
 const quantity=line.recommended/2;
 const partial={...draft,lines:[{...line,quantity,lineTotal:quantity*line.unitCost}],selectionKey:JSON.stringify([[line.ingredientId,quantity]]),total:quantity*line.unitCost};
 const first=issueDemoPurchase([],partial,{id:'DEMO-PO-partial',issuedAt,issuanceKey:'one'},analysis);
 const replay=issueDemoPurchase(first.documents,partial,{id:'DEMO-PO-duplicate',issuedAt,issuanceKey:'one'},analysis);
 assert.equal(replay.documents.length,1);
 assert.equal(demoDocumentCoverage(replay.documents,'scope-1',line.ingredientId,line.unit,line.recommended).remaining,quantity);
 const second=issueDemoPurchase(first.documents,partial,{id:'DEMO-PO-second',issuedAt,issuanceKey:'two'},analysis);
 assert.equal(second.documents.length,2);
 assert.equal(demoDocumentCoverage(second.documents,'scope-1',line.ingredientId,line.unit,line.recommended).remaining,0);
 assert.throws(()=>issueDemoPurchase(second.documents,partial,{id:'DEMO-PO-over',issuedAt,issuanceKey:'three'},analysis),/remaining/);
});

test('Demo persistence survives reload and isolates malformed or Live records without overwriting them',async()=>{
 const {analysis,draft}=demoPlan();let raw:string|null=null,sets=0;
 const storage={getItem:()=>raw,setItem:(_key:string,value:string)=>{sets++;raw=value;}};
 const lock=async<T,>(action:()=>T|Promise<T>)=>action();
 const result=await updateStoredDemoDocuments<ReturnType<typeof issueDemoPurchase>["document"]>(storage,lock,existing=>{const result=issueDemoPurchase(existing,draft,{id:'DEMO-PO-saved',issuedAt,issuanceKey:'persist'},analysis);return {documents:result.documents,result:result.document};});
 assert.equal(result.id,'DEMO-PO-saved');assert.equal(validateDemoDocuments(JSON.parse(raw!)).length,1);
 assert.throws(()=>validateDemoDocuments([{...result,mode:'live'}]));
 raw='{invalid';const previousSets=sets;
 await assert.rejects(updateStoredDemoDocuments(storage,lock,existing=>({documents:existing,result:null})));
 assert.equal(sets,previousSets);assert.equal(raw,'{invalid');assert.ok(demoPurchaseDocumentsKey.includes('demo'));
});

test('local locked concurrent issue retries persist a single document',async()=>{
 const {analysis,draft}=demoPlan();let raw:string|null=null;
 const storage={getItem:()=>raw,setItem:(_key:string,value:string)=>{raw=value;}};
 let tail=Promise.resolve();
 const lock=<T,>(action:()=>T|Promise<T>)=>{const next=tail.then(action);tail=next.then(()=>{},()=>{});return next;};
 await Promise.all([1,2].map(attempt=>updateStoredDemoDocuments(storage,lock,existing=>{const result=issueDemoPurchase(existing,draft,{id:'DEMO-PO-'+attempt,issuedAt,issuanceKey:'same-request'},analysis);return {documents:result.documents,result:result.document};})));
 assert.equal(validateDemoDocuments(JSON.parse(raw!)).length,1);
});

test('cancelled Demo documents release coverage only against freshly calculated demand and stock',()=>{
 const {analysis,draft}=demoPlan();
 const issued=issueDemoPurchase([],draft,{id:'DEMO-PO-cancel',issuedAt,issuanceKey:'cancel'},analysis);
 const cancelled=cancelDemoDocument(issued.documents,'DEMO-PO-cancel','2026-11-25T07:00:00Z');
 const current=structuredClone(fixture);for(const batch of current.batches)batch.quantity+=10000;
 const fresh=analyzeSnapshot(buildWorkspaceSnapshot(current,7));
 const item=fresh.stock.find(i=>i.id===draft.lines[0].ingredientId)!;
 const cover=demoDocumentCoverage(cancelled,'scope-fresh',item.id,item.unit,item.orderQuantity);
 assert.equal(cover.documented,0);assert.equal(cover.remaining,item.orderQuantity);
 assert.notEqual(item.orderQuantity,draft.lines[0].recommended);assert.equal(cover.requiresReview,false);
 const stale=demoDocumentCoverage(issued.documents,'scope-fresh',item.id,item.unit,item.orderQuantity);
 assert.equal(stale.requiresReview,true);
});

test('Add SKU is in the Rack toolbar and absent from Daily Stock', () => {
 const date = '2026-11-23';
 const rack = render(<LiveStockDashboard lots={[]} ingredients={[]} storageTypes={[]} controls={null}
  rackActions={<AddStockSkuButton date={date} onSaved={() => {}} />}/>);
 const toolbar = rack.slice(rack.indexOf('id="storage-room"'), rack.indexOf('aria-label="Previous storage zone"'));
 assert.match(toolbar, />Add SKU to stock<\/button>/);
 const daily = render(<DailyStock date={date} items={[]} canManage onChanged={() => {}}/>);
 assert.doesNotMatch(daily, /Add SKU to stock/);
});

test('daily stock stays linked from current inventory and distinguishes write access from missing setup', async () => {
 const html = render(<LiveStockDashboard lots={[]} ingredients={[]} storageTypes={[]} controls={null}/>);
 assert.match(html, /href="\/inventory\/#daily-stock"/);
 const signal = new AbortController().signal;
 const missing = {code: 'PGRST202', message: 'Daily stock management is missing'};
 const client = (data: boolean | null, error: typeof missing | null = null) => ({
  rpc: (name: string) => {
   assert.equal(name, 'can_manage_daily_stock');
   return {abortSignal: () => Promise.resolve({data, error})};
  },
 }) as unknown as SupabaseClient;
 assert.equal(await canManageStock(client(true), signal), true);
 assert.equal(await canManageStock(client(false), signal), false);
 await assert.rejects(canManageStock(client(null, missing), signal), error => error === missing);
});

test('daily stock never offers a partial set of confirmations as the full set', async () => {
 const confirmations = [{sku_id: 'i1', counted_quantity: '7.5', confirmed_at: '2026-11-23T00:00:00Z'}];
 const query = (count: number) => ({
  from: (table: string) => {
   assert.equal(table, 'stock_count_confirmations');
   const result = {
    select: () => result,
    eq: (column: string, value: string) => {
     assert.deepEqual([column, value], ['stock_date', '2026-11-23']);
     return result;
    },
    abortSignal: () => result,
    returns: () => Promise.resolve({data: confirmations, error: null, count}),
   };
   return result;
  },
 }) as unknown as SupabaseClient;
 const signal = new AbortController().signal;
 const complete = await loadStockConfirmations(query(1), '2026-11-23', signal);
 assert.deepEqual(complete.get('i1'), {quantity: 7.5, confirmedAt: confirmations[0].confirmed_at});
 await assert.rejects(loadStockConfirmations(query(2), '2026-11-23', signal), /incomplete result/);
});

test('routed Inventory always contains the snapshot calendar before authenticated data resolves',()=>{
 const html=render(<Inventory/>);
 assert.match(html,/aria-label="Stock date"/);assert.match(html,/aria-haspopup="dialog"/);
 assert.doesNotMatch(html,/Inventory source|Back to current stock/);
 assert.doesNotMatch(html,/Sign out/);
});

test('legacy identity mapping follows the teammate seed exactly; case-folding cannot authorize deletion',()=>{
 const rows=reconcileSupplierDirectory([supplier],[assignment],[ingredient],[{...legacy,name:'VERIFIED SUPPLIER'}],[terms]);
 assert.equal(rows.length,2);assert.ok(rows.some(row=>!row.supplier));
 const [known]=reconcileSupplierDirectory([supplier],[assignment],[ingredient],[legacy],[terms]);
 assert.equal(known.key,supplier.id);
 assert.match(supplierDeleteReason(known,[{supplier_id:supplier.id}]),/Referenced/);
 assert.match(supplierDeleteReason(known,[]),/No verified supplier-delete RPC/);
 assert.match(supplierDeleteReason(rows.find(row=>!row.supplier)!,[]),/immutable operational ID/);
});
