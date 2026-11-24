import type { SupabaseClient } from "@supabase/supabase-js";
import { isDate } from "@/lib/demo";

type WasteRow = {
  Date: string;
  Batch_ID: string;
  SKU_ID: string;
  Quantity: number;
  Base_Unit: string;
  Value_Of_Loss_USD: number;
  Reason: string;
};

export type WasteEntry = {
  id: string;
  date: string;
  batchId: string;
  skuId: string;
  name: string;
  quantity: number;
  unit: string;
  cost: number;
  reason: string;
};

const pageSize = 500;

async function loadWasteRows(client: SupabaseClient, from: string, through: string, signal: AbortSignal) {
  const rows: WasteRow[] = [];
  let expectedCount: number | null = null;
  do {
    const offset = rows.length;
    const { data, count, error } = await client.from("WasteReport")
      .select("Date,Batch_ID,SKU_ID,Quantity,Base_Unit,Value_Of_Loss_USD,Reason", { count: offset === 0 ? "exact" : undefined })
      .gte("Date", from).lte("Date", through)
      .order("Date", { ascending: false }).order("Batch_ID").order("SKU_ID")
      .range(offset, offset + pageSize - 1).abortSignal(signal).returns<WasteRow[]>();
    if (error) throw error;
    expectedCount ??= count;
    if (expectedCount === null || (!data.length && offset < expectedCount)) throw new Error("The waste query returned an incomplete result.");
    rows.push(...data);
  } while (rows.length < expectedCount);
  if (rows.length !== expectedCount) throw new Error("The waste query result changed while loading.");
  return rows;
}

export async function loadWasteReport(client: SupabaseClient, from: string, through: string, signal: AbortSignal): Promise<WasteEntry[]> {
  const [rows, catalog] = await Promise.all([
    loadWasteRows(client, from, through, signal),
    client.from("SKU_Master").select("SKU_ID,SKU_Name").abortSignal(signal).returns<{ SKU_ID: string; SKU_Name: string }[]>(),
  ]);
  const names = new Map(catalog.data?.map(row => [row.SKU_ID, row.SKU_Name]));
  const entries = rows.map(row => {
    if (!isDate(row.Date) || !Number.isFinite(row.Quantity) || !Number.isFinite(row.Value_Of_Loss_USD)) {
      throw new Error("Invalid waste record.");
    }
    return {
      id: JSON.stringify([row.Date, row.Batch_ID, row.SKU_ID]), date: row.Date, skuId: row.SKU_ID, batchId: row.Batch_ID,
      name: names.get(row.SKU_ID) ?? row.SKU_ID, quantity: row.Quantity, unit: row.Base_Unit,
      cost: row.Value_Of_Loss_USD, reason: row.Reason,
    };
  });
  if (new Set(entries.map(entry => entry.id)).size !== entries.length) throw new Error("The waste query returned duplicate records.");
  return entries;
}
