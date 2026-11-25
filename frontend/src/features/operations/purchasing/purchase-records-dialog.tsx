"use client";
import {useEffect,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {Badge,Empty,Modal,TableScroll} from '@/components/ui';
import {useLanguage} from '@/lib/language';
import {downloadCsv,number} from '@/lib/demo';
import {bangkokDate} from './replenishment';
import {inventoryReadError} from '../inventory/storage-zone';
import {readPurchaseReceipts,type LotRow,type readProduction} from '../production';
import {purchaseRecord,purchaseRecordPdfDefinition,type PurchaseRecord} from './purchase-record-document';
import {PurchaseOrderList} from './purchase-orders';
type Data=NonNullable<Awaited<ReturnType<typeof readProduction>>>;
export function PurchaseRecordsDialog({mode,client,data,onClose}:{mode:'documents'|'receipts';client:SupabaseClient;data:Data;onClose:()=>void}){
 const {t}=useLanguage(),[selected,setSelected]=useState<PurchaseRecord>(),[history,setHistory]=useState(false);
 return <Modal title={t(mode==='documents'?'View documents':'Received items')} description="Supabase · Read-only" onClose={onClose}>
 {mode==='documents'?<>
 {selected?<PurchaseRecordDetails record={selected} onBack={()=>setSelected(undefined)}/>:<>
 {data.orders.length?<TableScroll label={t('Purchase documents')}><table><thead><tr><th>{t('Order')}</th><th>{t('Order date')}</th><th>{t('Status')}</th><th>{t('Actions')}</th></tr></thead><tbody>{data.orders.map(order=>{const record=purchaseRecord(order,data.ingredients,data.suppliers);return <tr key={order.id}><td>{order.id}</td><td>{order.created_on}</td><td>{t(record.status)}</td><td><button className="button compact" type="button" onClick={()=>setSelected(record)}>{t('View / download')}</button></td></tr>;})}</tbody></table></TableScroll>:<Empty message="No live purchase orders yet. Assign ingredients to an active supplier to start."/>}
 </>}
 <button className="button" type="button" aria-expanded={history} onClick={()=>setHistory(v=>!v)}>{t('Historical records')}</button>{history&&<PurchaseOrderList/>}
 </>:<PurchaseReceiptHistory client={client} data={data}/>}
 </Modal>;
}
export function PurchaseRecordDetails({record,onBack}:{record:PurchaseRecord;onBack:()=>void}){
 const {t}=useLanguage(),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 async function pdf(){if(busy)return;setBusy(true);setError(false);try{const {downloadPurchaseRecordPdf}=await import('@/lib/purchase-pdf');await downloadPurchaseRecordPdf(purchaseRecordPdfDefinition(record,t),record.id);}catch{setError(true);}finally{setBusy(false);}}
 return <><h3>{record.id}</h3><p className="notice">{t('Read-only copy of Supabase records. Not a tax invoice.')}</p>
 <TableScroll label={t('Purchase order record')}><table><tbody>{[['Supplier',record.supplier],['Ingredient',record.name],['Order date',record.orderedOn],['Expected on',record.expectedOn??t('Unknown')],['Status',t(record.status)],
 ['Ordered quantity',number(record.ordered)+' '+(record.unit??t('Unknown'))],['Received quantity',number(record.received)+' '+(record.unit??t('Unknown'))],['Outstanding quantity',number(record.outstanding)+' '+(record.unit??t('Unknown'))],
 ['Unit cost (USD)',record.unitCost===null?t('Unknown'):number(record.unitCost)],['Estimated cost',record.total===null?t('Unknown'):number(record.total)+' USD']].map(([label,value])=><tr key={label}><th>{t(label)}</th><td>{value}</td></tr>)}</tbody></table></TableScroll>
 <div className="dialog-actions"><button className="button" type="button" onClick={onBack}>{t('Back')}</button><button className="button" type="button" onClick={()=>downloadCsv(record.id+'.csv',[Object.keys(record),Object.values(record).map(v=>v===null?'':String(v))])}>{t('Download CSV')}</button><button className="button primary" type="button" disabled={busy} onClick={()=>void pdf()}>{t(busy?'Preparing PDF…':'Download PDF')}</button></div>{error&&<p className="notice warning" role="alert">{t('The PDF could not be created. Please try again.')}</p>}</>;
}
export function PurchaseReceiptHistory({client,data}:{client:SupabaseClient;data:Data}){
 const {t,formatDate}=useLanguage(),[rows,setRows]=useState<LotRow[]>(),[error,setError]=useState<'permission'|'load'|'setup'>(),[generation,setGeneration]=useState(0);
 useEffect(()=>{const controller=new AbortController();setRows(undefined);setError(undefined);readPurchaseReceipts(client,controller.signal).then(value=>{if(!controller.signal.aborted)setRows(value);},cause=>{if(!controller.signal.aborted)setError(inventoryReadError(cause));});return()=>controller.abort();},[client,generation]);
 if(error)return <><p role="alert" className="notice warning">{t(error==='permission'?'Permission denied reading receipt history.':'Receipt history could not be loaded. No zero balance is inferred.')}</p><button type="button" className="button" onClick={()=>setGeneration(v=>v+1)}>{t('Retry')}</button></>;
 if(!rows)return <p role="status">{t('Loading Supabase records…')}</p>;
 if(!rows.length)return <Empty message="No purchase receipts are visible to this account."/>;
 const today=bangkokDate();
 return <TableScroll label={t('Received items')}><table><thead><tr>{['Order','Batch','Ingredient','Received on','Received quantity','Use by','Status'].map(h=><th key={h}>{t(h)}</th>)}</tr></thead><tbody>{rows.map(lot=><tr key={lot.id}><td>{lot.order_id}</td><td>{lot.lot_code}</td><td>{data.ingredients.find(i=>i.sku_id===lot.sku_id)?.sku_name??lot.sku_id}</td><td>{formatDate(lot.received_on,true)}</td><td>{number(lot.received)} {data.ingredients.find(i=>i.sku_id===lot.sku_id)?.unit??t('Unknown')}</td><td>{formatDate(lot.expires_on,true)}</td><td><Badge tone={lot.received_on>today?'amber':'neutral'}>{t(lot.received_on>today?'Future-dated receipt — review required':'Received')}</Badge></td></tr>)}</tbody></table></TableScroll>;
}
