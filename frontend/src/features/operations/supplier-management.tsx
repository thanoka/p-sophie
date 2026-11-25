"use client";
import {useEffect,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {Trash2} from 'lucide-react';
import {Empty,TableScroll} from '@/components/ui';
import {useLanguage} from '@/lib/language';
import {loadSuppliers,type LiveSupplier} from './purchasing/data';
import {SupplierDetails} from './purchasing/live-suppliers';
import {reconcileSupplierDirectory,loadSupplierTerms,supplierDeleteReason,type IngredientTerms,type SupplierEntry} from './supplier-directory-model';
import type {readProduction,SupplierRow} from './production';
import type {OperationsCapabilities} from './operations-capabilities';
type Data=NonNullable<Awaited<ReturnType<typeof readProduction>>>;
export function SupplierManagement({client,data,capabilities,onManage,onToggle}:{client:SupabaseClient;data:Data;capabilities:OperationsCapabilities;onManage:(supplier:SupplierRow)=>void;onToggle:(supplier:SupplierRow)=>void}){
 const {t,language}=useLanguage(),c=(en:string,th:string)=>language==='th'?th:en;
 const [legacy,setLegacy]=useState<LiveSupplier[]>([]),[terms,setTerms]=useState<IngredientTerms[]>([]),[error,setError]=useState(false),[details,setDetails]=useState<SupplierEntry>();
 useEffect(()=>{const controller=new AbortController();setLegacy([]);setTerms([]);setError(false);
  void Promise.allSettled([loadSuppliers(client,controller.signal),loadSupplierTerms(client,controller.signal)]).then(([directory,metadata])=>{
   if(controller.signal.aborted)return;
   if(directory.status==='fulfilled')setLegacy(directory.value);else setError(true);
   if(metadata.status==='fulfilled')setTerms(metadata.value);else setError(true);
  });return()=>controller.abort();},[client,data]);
 const rows=reconcileSupplierDirectory(data.suppliers,data.supplierItems,data.ingredients,legacy,terms);
 return <>
 {error && <p role="alert" className="notice warning">{c('Some legacy supplier details or ingredient terms could not be loaded. Unknown values are not estimated.','ข้อมูลผู้ขายเดิมหรือเงื่อนไขวัตถุดิบบางส่วนอ่านไม่ได้ จะแสดงค่าที่ไม่ทราบโดยไม่ประมาณค่า')}</p>}
 {legacy.length>0 && <p className="notice">{c('Legacy details are matched by name only. Operational ingredient assignments determine purchase order choices.','รายละเอียดเดิมจับคู่จากชื่อเท่านั้น การเลือกวัตถุดิบในใบสั่งซื้อใช้รายการที่ผูกกับรหัสผู้ขาย Operations')}</p>}
 {!capabilities.canWrite && <p className="notice" role="status">{t(capabilities.reason)}</p>}
 {rows.length?<TableScroll label={t('Suppliers')}><table><thead><tr>{['Supplier','Contact','Status','Actions'].map(h=><th key={h}>{t(h)}</th>)}</tr></thead><tbody>{rows.map(row=>{
  const reason=!row.supplier?c('Legacy record has no verified operational supplier ID.','ข้อมูลเดิมยังไม่มีรหัสผู้ขาย Operations ที่ยืนยันแล้ว'):row.ambiguous?c('Supplier identity is ambiguous; resolve duplicate names before editing.','ชื่อผู้ขายซ้ำ ต้องยืนยันรหัสผู้ขายก่อนแก้ไข'):!capabilities.canWrite?t(capabilities.reason):'';
  const deleteReason=t(supplierDeleteReason(row,data.orders));
  return <tr key={row.key}><td><strong>{row.name}</strong><small>Supabase · {row.supplier?'Operations':'Legacy'}</small></td><td>{row.contact||'—'}</td><td>{row.active===null?c('Unknown','ไม่ทราบ'):t(row.active?'Active':'Inactive')}</td><td><div className="row-buttons">
   <button type="button" className="button compact" onClick={()=>setDetails(row)}>{c('Ingredient details','รายละเอียดวัตถุดิบ')}</button>
   <span title={reason}><button className="button compact" type="button" disabled={!!reason} onClick={()=>onManage(row.supplier!)}>{c('Manage','จัดการ')}</button></span>
   <span title={reason}><button className="button compact" type="button" disabled={!!reason} onClick={()=>onToggle(row.supplier!)}>{c(row.active?'Deactivate':'Activate',row.active?'ปิดใช้งาน':'เปิดใช้งาน')}</button></span>
   <span title={deleteReason}><button className="icon-button outline" type="button" disabled aria-label={c('Delete','ลบ')} title={deleteReason}><Trash2 size={16} aria-hidden="true"/></button></span>
   </div>{reason && <small>{reason}</small>}<small>{deleteReason}</small></td></tr>;
 })}</tbody></table></TableScroll>:<Empty message="No supplier records are available."/>}
 {details && <SupplierDetails supplier={details.details} onClose={()=>setDetails(undefined)}/>}
 </>;
}
