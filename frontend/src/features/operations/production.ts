import type { SupabaseClient } from "@supabase/supabase-js";

export type IngredientOption = { sku_id: string; sku_name: string | null; unit: string | null; unit_cost: number | null };
export type SupplierRow = { id: string; name: string; contact: string; active: boolean };
export type SupplierItem = { supplier_id: string; sku_id: string; active: boolean };
export type OrderRow = {
  id: string; supplier_id: string; sku_id: string; ordered: number; received: number;
  created_on: string; expected_on: string | null; cancelled_at: string | null; unit_cost: number | null;
};
export type LotRow = {
  id: string; order_id: string | null; sku_id: string; lot_code: string;
  received_on: string; expires_on: string; received: number; available: number;
};
export type WasteRow = { id: string; lot_id: string; recorded_on: string; quantity: number; reason: string; unit_cost: number | null };
export type OperationsRole = "viewer" | "operator" | "pos";
export type LiveSection = "inventory" | "waste" | "purchasing" | "suppliers";
export type OperationAction = "opening_lot" | "create_order" | "receive_order" | "cancel_order" |
  "record_waste" | "save_supplier" | "assign_supplier";

const pageSize = 100;

async function readRows<T>(client: SupabaseClient, table: string, columns: string, key: string, signal: AbortSignal) {
  const rows: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from(table).select(columns)
      .order(key).range(offset, offset + pageSize - 1).abortSignal(signal).returns<T[]>();
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

async function readCatalog(client: SupabaseClient, signal: AbortSignal) {
  const rows: IngredientOption[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.rpc("operations_catalog")
      .order("sku_id").range(offset, offset + pageSize - 1).abortSignal(signal);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Operations catalog returned an unexpected response.");
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export async function readProduction(client: SupabaseClient, section: LiveSection, signal: AbortSignal) {
  const { data, error } = await client.rpc("operations_role").abortSignal(signal).returns<OperationsRole | null>();
  if (error) throw error;
  if (!data) return null;

  const catalog = readCatalog(client, signal);
  const storage = section === "inventory" && data !== "pos"
    ? readRows<{ SKU_ID: string; Storage_Type: string | null }>(client, "SKU_Master", '"SKU_ID","Storage_Type"', "SKU_ID", signal) : [];
  const lots = section === "inventory" || section === "waste"
    ? readRows<LotRow>(client, "operations_lots", "id,order_id,sku_id,lot_code,received_on,expires_on,received,available", "id", signal) : [];
  const orders = section === "purchasing" || section === "suppliers"
    ? readRows<OrderRow>(client, "operations_orders", "id,supplier_id,sku_id,ordered,received,created_on,expected_on,cancelled_at,unit_cost", "id", signal) : [];
  const waste = section === "waste"
    ? readRows<WasteRow>(client, "operations_waste", "id,lot_id,recorded_on,quantity,reason,unit_cost", "id", signal) : [];
  const suppliers = section === "purchasing" || section === "suppliers"
    ? readRows<SupplierRow>(client, "operations_suppliers", "id,name,contact,active", "id", signal) : [];
  const supplierItems = section === "purchasing" || section === "suppliers"
    ? readSupplierItems(client, signal) : [];

  const [ingredients, stock, purchases, loss, directory, items, storageTypes] = await Promise.all([catalog, lots, orders, waste, suppliers, supplierItems, storage]);
  return { role: data, ingredients, lots: stock, orders: purchases, waste: loss, suppliers: directory, supplierItems: items, storageTypes };
}

async function readSupplierItems(client: SupabaseClient, signal: AbortSignal) {
  const rows: SupplierItem[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from("operations_supplier_items").select("supplier_id,sku_id,active")
      .order("supplier_id").order("sku_id").range(offset, offset + pageSize - 1)
      .abortSignal(signal).returns<SupplierItem[]>();
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export async function writeOperation(client: SupabaseClient, requestId: string, action: OperationAction, details: Record<string, string | boolean>) {
  const { error } = await client.rpc("operations_command", { request_id: requestId, action, details });
  if (error) throw error;
}

/** Actual purchase receipts only. Opening balances are not PO receipts. */
export async function readPurchaseReceipts(client:SupabaseClient,signal:AbortSignal){
 const lots=await readRows<LotRow>(client,"operations_lots","id,order_id,sku_id,lot_code,received_on,expires_on,received,available","id",signal);
 return lots.filter(lot=>lot.order_id!==null).sort((a,b)=>b.received_on.localeCompare(a.received_on)||a.id.localeCompare(b.id));
}
