import type { SupabaseClient } from "@supabase/supabase-js";
import { ingredientColumns, lotUsageColumns, stockColumns } from "../../../../backend/modules/operations/inventory";
import { purchaseColumns } from "../../../../backend/modules/operations/purchasing";
import { supplierColumns } from "../../../../backend/modules/operations/suppliers";
import { wasteColumns } from "../../../../backend/modules/operations/waste";

export const operationSources = {
  inventory: { label: "Daily stock", table: "SKU", columns: stockColumns, order: [{ column: "Date", descending: true }, { column: "SKU_ID" }] },
  ingredients: { label: "Ingredients", table: "SKU_Master", columns: ingredientColumns, order: [{ column: "SKU_ID" }] },
  lots: { label: "Lot usage", table: "Lot_Usage", columns: lotUsageColumns, order: [{ column: "Date", descending: true }, { column: "Batch_ID" }, { column: "SKU_ID" }] },
  waste: { label: "Waste report", table: "WasteReport", columns: wasteColumns, order: [{ column: "Date", descending: true }, { column: "SKU_ID" }, { column: "Batch_ID" }] },
  purchasing: { label: "Purchase orders", table: "Purchase_Orders", columns: purchaseColumns, order: [{ column: "Order_Date", descending: true }, { column: "Batch_ID" }] },
  suppliers: { label: "Suppliers", table: "Supplier", columns: supplierColumns, order: [{ column: "Supplier name" }, { column: "Supplier's supplies name" }] },
} as const;

export type OperationSection = keyof typeof operationSources;
export type OperationRow = Record<string, string | number | null>;
export const operationsPageSize = 25;

export async function readOperationsPage(client: SupabaseClient, section: OperationSection, page: number, signal: AbortSignal) {
  const source = operationSources[section];
  const offset = page * operationsPageSize;
  const query = client.from(source.table)
    .select(source.columns.map(column => JSON.stringify(column)).join(","));
  for (const order of source.order) {
    query.order(JSON.stringify(order.column), { ascending: !("descending" in order && order.descending) });
  }
  const { data, error } = await query.range(offset, offset + operationsPageSize)
    .abortSignal(signal).returns<OperationRow[]>();
  if (error) throw error;
  return { rows: data.slice(0, operationsPageSize), more: data.length > operationsPageSize };
}
