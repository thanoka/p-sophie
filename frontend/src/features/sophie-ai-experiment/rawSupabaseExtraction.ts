import type { ReadClient } from "./supabaseForecastRepository";
import { knownMappings, type TableName, type Row } from "./supabaseDataAdapter";
export const rawTables = ["Menu","BOM","POS","SKU","SKU_Master","Promotion","Festival_Calendar"] as const;
/** Whole response only: no offset/keyset pagination or inferred key.
 * Completeness is scoped to RLS-visible rows in this single request, not a frozen dataset. */
export async function readRawTable(client: ReadClient, table: typeof rawTables[number], signal: AbortSignal) {
  const mapping = table in knownMappings ? knownMappings[table as keyof typeof knownMappings] : null;
  // Context tables have no reviewed mapping; preserve their raw columns without interpreting features.
  const columns=mapping ? [...new Set(Object.values(mapping))].map(c=>'"'+c+'"').join(",") : "*";
  let query=client.from(table as TableName).select(columns,{count:"exact"}).range(0,999);
  if(!query.abortSignal)throw Error("REQUEST_CANCELLATION_REQUIRED");
  const response=await query.abortSignal(signal);
  if(response.error||(response.status??200)>=400)throw Error("RAW_READ_DENIED_OR_FAILED");
  if(!Array.isArray(response.data)||!Number.isSafeInteger(response.count)||response.count!<0)throw Error("EXACT_VISIBLE_COUNT_REQUIRED");
  const complete=response.data.length===response.count;
  return {table,columns,visibleCount:response.count,rowsExtracted:response.data.length,
    completeSingleResponse:complete,raw:response.data as Row[],
    blocker:complete?null:"SERVER_ROW_CAP_REQUIRES_VERIFIED_PARTITION_OR_PAGINATION",
    constraintsVerified:false,immutableRevisionVerified:false,trainingReady:false};
}

/** Owner-supplied public PK/unique-index exports, received 2026-11-25.
 * References: constraints 5c76e6b6-7b4c-4de9-b957-8391e23ee2b3;
 * indexes 7decad0b-7b56-42e9-ab59-b884318f7837. No inferred timestamp/SKU key. */
export const verifiedRawKeys = {
 Menu:["SKU_ID"],BOM:["Menu_SKU_ID","Ingredient_SKU_ID"],
 POS:["Invoice_Key","Menu_SKU_ID"],SKU:["Date","SKU_ID"],SKU_Master:["SKU_ID"],
 Promotion:["Promotion_ID"],Festival_Calendar:["Festival"],
} as const;
export async function readVerifiedRawTable(client:ReadClient,table:typeof rawTables[number],signal:AbortSignal,today:string) {
 const keys=verifiedRawKeys[table];
 const mapping=table in knownMappings?knownMappings[table as keyof typeof knownMappings]:null;
 // For raw context exports columns are deliberately uninterpreted.
 const contextColumns:Record<string,string[]> = {
 Promotion:["Promotion_ID","Promotion_Name","Start_Date","End_Date","Type","Discount_Rate","Fixed_Discount_USD","Minimum_Basket_USD","Channel","Weekdays","Festival"],
 Festival_Calendar:["Festival","Start","End","Days","Type","Source","Verification"],
 };
 const columns=[...new Set([...(mapping?Object.values(mapping):contextColumns[table]),...keys])];
 const {createSupabaseForecastRepository}=await import("./supabaseForecastRepository");
 const repository=createSupabaseForecastRepository({[table]:{columns,uniqueKey:keys,mapping:Object.fromEntries(columns.map(c=>[c,c]))}},
   {mode:"live",today,asOfDate:today},client,{pagination:"keyset",pageSize:1000,maxPages:1000,maxReadRows:500000,signal});
 const raw:Row[]=[];
 for await(const batch of repository.streamRawTable(table))raw.push(...batch);
 return {table,columns,visibleCount:raw.length,rowsExtracted:raw.length,
   completeSingleResponse:false,completePaginatedExtraction:true,uniqueKey:[...keys],
   schemaEvidence:"owner-constraints-5c76e6b6-and-indexes-7decad0b-20261125",
   raw,blocker:null,constraintsVerified:true,immutableRevisionVerified:false,trainingReady:false};
}
