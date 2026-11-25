import type { SupabaseClient } from "@supabase/supabase-js";
import { readProduction } from "@/features/operations/production";
import { isDate } from "@/lib/demo";
import { getSupabaseClient } from "@/lib/supabase";

export type CalendarDelivery = {
  id: string;
  ingredient: string;
  supplier: string | null;
  quantity: number | null;
  unit?: string | null;
} & ({ kind: "scheduled"; sku: string; partiallyReceived: boolean } | { kind: "received"; lot: string });

type HistoricalReceipt = {
  Batch_ID: string;
  SKU_ID: string | null;
  Supplier_Name: string | null;
  Receipt_Date: string;
  Qty_Base: number | null;
  SKU_Master: { SKU_Name: string | null; Base_Unit: string | null } | null;
};

type LiveReceipt = {
  id: string;
  order_id: string;
  lot_code: string;
  received_on: string;
  received: number;
};

type ReceiptSource = "Purchase_Orders" | "operations_lots";
type DatedQuery = {
  client: SupabaseClient;
  first: string;
  next: string;
  signal: AbortSignal;
};

async function readReceiptPages<T>({ client, first, next, signal }: DatedQuery,
  table: ReceiptSource, columns: string, dateColumn: string, key: string) {
  const rows: T[] = [];
  const pageSize = 500;
  for (let start = 0; ; start += pageSize) {
    const query = client.from(table).select(columns)
      .gte(dateColumn, first).lt(dateColumn, next);
    if (table === "Purchase_Orders") query.eq("Status", "Received");
    else query.not("order_id", "is", null);
    const { data, error } = await query.order(dateColumn).order(key)
      .range(start, start + pageSize - 1).abortSignal(signal).returns<T[]>();
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export async function readCalendarDeliveries(first: string, next: string, signal: AbortSignal) {
  const client = getSupabaseClient();
  const data = await readProduction(client, "purchasing", signal);
  if (!data || data.role === "pos") return null;

  const range = { client, first, next, signal };
  const [history, receipts] = await Promise.all([
    readReceiptPages<HistoricalReceipt>(range, "Purchase_Orders",
      "Batch_ID,SKU_ID,Supplier_Name,Receipt_Date,Qty_Base,SKU_Master(SKU_Name,Base_Unit)", "Receipt_Date", "Batch_ID"),
    readReceiptPages<LiveReceipt>(range, "operations_lots",
      "id,order_id,lot_code,received_on,received", "received_on", "id"),
  ]);
  const ingredients = new Map(data.ingredients.map(item => [item.sku_id, item]));
  const suppliers = new Map(data.suppliers.map(item => [item.id, item.name]));
  const orders = new Map(data.orders.map(order => [order.id, order]));
  const deliveries = new Map<string, CalendarDelivery[]>();

  function add(date: string, entry: CalendarDelivery) {
    if (!isDate(date) || date < first || date >= next) return;
    const day = deliveries.get(date);
    if (day) day.push(entry);
    else deliveries.set(date, [entry]);
  }

  for (const order of data.orders) {
    if (!order.expected_on || order.cancelled_at || order.received >= order.ordered) continue;
    const ingredient = ingredients.get(order.sku_id);
    add(order.expected_on, {
      id: order.id,
      kind: "scheduled",
      sku: order.sku_id,
      ingredient: ingredient?.sku_name || order.sku_id,
      supplier: suppliers.get(order.supplier_id) || order.supplier_id,
      quantity: order.ordered - order.received,
      unit: ingredient?.unit,
      partiallyReceived: order.received > 0,
    });
  }

  for (const row of history) {
    add(row.Receipt_Date, {
      id: "history-" + row.Batch_ID,
      kind: "received",
      ingredient: row.SKU_Master?.SKU_Name || row.SKU_ID || row.Batch_ID,
      supplier: row.Supplier_Name,
      quantity: row.Qty_Base,
      unit: row.SKU_Master?.Base_Unit,
      lot: row.Batch_ID,
    });
  }

  for (const receipt of receipts) {
    const order = orders.get(receipt.order_id);
    if (!order) continue;
    const ingredient = ingredients.get(order.sku_id);
    add(receipt.received_on, {
      id: "receipt-" + receipt.id,
      kind: "received",
      ingredient: ingredient?.sku_name || order.sku_id,
      supplier: suppliers.get(order.supplier_id) || order.supplier_id,
      quantity: receipt.received,
      unit: ingredient?.unit,
      lot: receipt.lot_code,
    });
  }

  return deliveries;
}
