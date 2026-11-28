import test from "node:test";
import assert from "node:assert/strict";
import {readRawTable} from "./rawSupabaseExtraction";
import type {ReadClient} from "./supabaseForecastRepository";
function client(count:number,data:unknown[],error:unknown=null):ReadClient {const q:any={range:()=>q,abortSignal:()=>q,then:(resolve:any)=>Promise.resolve({count,data,error,status:error?403:206}).then(resolve)};return {from:()=>({select:()=>q})};}
test("complete single-response extract preserves duplicates and raw values",async()=>{const row={SKU_ID:"a",SKU_Name:" A "};const r=await readRawTable(client(2,[row,row]),"Menu",new AbortController().signal);assert.equal(r.completeSingleResponse,true);assert.equal(r.raw.length,2);assert.equal(r.raw[0].SKU_Name," A ");assert.equal(r.trainingReady,false);});
test("row caps are retained as incomplete raw samples, never training inputs",async()=>{const r=await readRawTable(client(196546,[{}]),"POS",new AbortController().signal);assert.equal(r.completeSingleResponse,false);assert.match(r.blocker!,/SERVER_ROW_CAP/);});
test("permission failures never use Demo and missing counts cannot prove completeness",async()=>{await assert.rejects(()=>readRawTable(client(0,[],{}),"Menu",new AbortController().signal));await assert.rejects(()=>readRawTable(client(null as any,[]),"Menu",new AbortController().signal));});

test("verified raw extraction reuses composite keyset and reaches rows beyond the first page",async()=>{
 const {readVerifiedRawTable}=await import("./rawSupabaseExtraction");
 const rows=Array.from({length:1002},(_,i)=>({Invoice_Key:"INV"+String(i).padStart(5,"0"),Menu_SKU_ID:"MENU",Order_DateTime:"2026-11-01T00:00:00Z",Quantity:1,Promotion_ID:null}));
 let position=0; const ordered:string[]=[];
 const c:ReadClient={from:()=>({select:()=>{const q:any={order:(key:string)=>{ordered.push(key);return q},or:()=>{position=1000;return q},range:()=>q,abortSignal:()=>q,then:(resolve:any)=>Promise.resolve({data:rows.slice(position,position+1000),count:rows.length-position,status:206,error:null}).then(resolve)};return q;}})};
 const result=await readVerifiedRawTable(c,"POS",new AbortController().signal,"2026-11-25");
 assert.equal(result.rowsExtracted,1002);assert.equal(result.completePaginatedExtraction,true);
 assert.deepEqual(result.uniqueKey,["Invoice_Key","Menu_SKU_ID"]);assert.ok(ordered.includes("Invoice_Key"));
 assert.equal(result.raw[1001].Invoice_Key,"INV01001");assert.equal(result.trainingReady,false);
});
