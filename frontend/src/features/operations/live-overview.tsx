"use client";
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {Package,ShoppingCart,Trash2,Truck} from 'lucide-react';
import {Metric,PageHeading,Panel,Empty} from '@/components/ui';
import {getSupabaseClient} from '@/lib/supabase';
import {useLanguage} from '@/lib/language';
import {readProduction} from './production';
type Data=NonNullable<Awaited<ReturnType<typeof readProduction>>>;
export function LiveOverview(){
 const {language,t}=useLanguage(),c=(en:string,th:string)=>language==='th'?th:en;
 const [data,setData]=useState<{stock:Data;orders:Data;waste:Data}>(),[state,setState]=useState<'loading'|'error'|'denied'|'ready'>('loading'),[generation,setGeneration]=useState(0);
 useEffect(()=>{const controller=new AbortController();setData(undefined);setState('loading');
  try {const client=getSupabaseClient();void Promise.all(['inventory','purchasing','waste'].map(section=>readProduction(client,section as 'inventory'|'purchasing'|'waste',controller.signal))).then(([stock,orders,waste])=>{
   if(controller.signal.aborted)return;
   if(!stock||!orders||!waste||stock.role==='pos'){setState('denied');return;}setData({stock,orders,waste});setState('ready');
  }).catch(()=>{if(!controller.signal.aborted)setState('error');});}catch{setState('error');}
  return()=>controller.abort();},[generation]);
 return <><PageHeading title={c('StockSophie overview','ภาพรวม StockSophie')} description={c('SUPABASE · Current accessible Operations records. Counts are not historical stock or sales estimates.','SUPABASE · ข้อมูล Operations ที่บัญชีนี้อ่านได้ จำนวนรายการไม่ใช่ยอดขายหรือสต็อกย้อนหลัง')} actions={<button type="button" className="button" onClick={()=>setGeneration(v=>v+1)} disabled={state==='loading'}>{t('Refresh records')}</button>}/>
 {state==='loading'&&<p role="status">{t('Loading Supabase records…')}</p>}
 {state==='error'&&<p className="notice warning" role="alert">{c('Actual Operations records could not be loaded. No sample data is substituted.','อ่านข้อมูล Operations จริงไม่ได้ ไม่มีการใช้ข้อมูลตัวอย่างแทน')}</p>}
 {state==='denied'&&<Empty message="This account does not yet have Operations access."/>}
 {data&&<div className="metrics four"><Metric label={c('Recorded stock lots','ล็อตสินค้าที่บันทึก')} value={data.stock.lots.length} icon={Package}/><Metric label={t('Open purchase orders')} value={data.orders.orders.filter(o=>!o.cancelled_at&&o.received<o.ordered).length} icon={ShoppingCart}/><Metric label={t('Active suppliers')} value={data.orders.suppliers.filter(s=>s.active).length} icon={Truck}/><Metric label={c('Recorded waste entries','รายการของเสียที่บันทึก')} value={data.waste.waste.length} icon={Trash2}/></div>}
 <Panel title={c('Operations','การดำเนินงาน')}><div className="row-buttons">{[['/pos/','Point of Sale'],['/menu/','Menu & Margins'],['/promotions/calendar/','Promotion calendar'],['/inventory/','Storage room'],['/purchasing/','Orders & Suppliers'],['/waste/','Waste report']].map(([href,label])=><Link key={href} className="button" href={href}>{t(label)}</Link>)}</div></Panel>
 <Panel title={c('Forecast and Sophie AI','พยากรณ์และ Sophie AI')}><p className="notice">{c('LightGBM V4 remains SIMULATION. Live Forecast is disabled until training and input validation pass.','LightGBM V4 เป็น SIMULATION แยกจากข้อมูลจริง ยังไม่เปิด Live Forecast จนกว่าการฝึกและตรวจข้อมูลจะผ่าน')}</p><Link className="button" href="/forecast/">{t('Demand forecast')}</Link></Panel></>;
}
