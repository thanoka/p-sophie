import type { SupabaseClient } from "@supabase/supabase-js";

type SupplierRow = {
  name: string;
  description: string | null;
  supply: string;
  minimumOrder: number | null;
  leadTime: number | null;
};

export type LiveSupplier = {
  name: string;
  description: string | null;
  supplies: Pick<SupplierRow, "supply" | "minimumOrder" | "leadTime">[];
};

const supplierSelection = [
  'name:"Supplier name"',
  'description:"Supplier description"',
  'supply:"Supplier\'s supplies name"',
  'minimumOrder:"Supplier\'s minimum order"',
  'leadTime:"Lead Time(days)"',
].join(",");

export async function canReadPurchasing(client: SupabaseClient, signal: AbortSignal) {
  const { data, error } = await client.rpc("operations_role").abortSignal(signal);
  if (error) throw error;
  return data === "viewer" || data === "operator";
}

export async function loadSuppliers(client: SupabaseClient, signal: AbortSignal): Promise<LiveSupplier[]> {
  const directory = new Map<string, LiveSupplier>();
  let offset = 0;
  let expectedCount: number | null = null;
  do {
    const { data, count, error } = await client.from("Supplier")
      .select(supplierSelection, { count: offset === 0 ? "exact" : undefined })
      .order('"Supplier name"').order('"Supplier\'s supplies name"')
      .range(offset, offset + 499).abortSignal(signal).returns<SupplierRow[]>();
    if (error) throw error;
    expectedCount ??= count;
    if (expectedCount === null || offset + data.length > expectedCount || (!data.length && offset < expectedCount)) {
      throw new Error("Incomplete supplier data.");
    }
    for (const row of data) {
      const supplier = directory.get(row.name) ?? { name: row.name, description: row.description, supplies: [] };
      supplier.supplies.push({ supply: row.supply, minimumOrder: row.minimumOrder, leadTime: row.leadTime });
      directory.set(row.name, supplier);
    }
    offset += data.length;
  } while (offset < expectedCount);
  return [...directory.values()];
}

export type PurchaseOrder = {
  Batch_ID: string;
  SKU_ID: string | null;
  Supplier_Name: string | null;
  Order_Date: string | null;
  Receipt_Date: string | null;
  Purchase_Units: number | null;
  Qty_Base: number | null;
  Purchase_Cost_USD: number | null;
  Status: string | null;
  SKU_Master: { SKU_Name: string | null; Buy_Unit: string | null; Base_Unit: string | null } | null;
};

export type PurchaseOrderRequest = {
  page: number;
  batchId: string;
  supplier: string;
  status: string;
  orderedOn: string;
};

export const orderPageSize = 25;
export type PurchaseOrderPage = { orders: PurchaseOrder[]; count: number };

export async function loadPurchaseOrders(client: SupabaseClient, request: PurchaseOrderRequest, signal: AbortSignal): Promise<PurchaseOrderPage> {
  const offset = request.page * orderPageSize;
  let query = client.from("Purchase_Orders")
    .select("Batch_ID,SKU_ID,Supplier_Name,Order_Date,Receipt_Date,Purchase_Units,Qty_Base,Purchase_Cost_USD,Status,SKU_Master(SKU_Name,Buy_Unit,Base_Unit)", { count: "exact" });
  if (request.batchId) query = query.eq("Batch_ID", request.batchId);
  if (request.supplier) query = query.eq("Supplier_Name", request.supplier);
  if (request.status) query = query.eq("Status", request.status);
  if (request.orderedOn) query = query.eq("Order_Date", request.orderedOn);

  const { data, count, error } = await query.order("Order_Date", { ascending: false, nullsFirst: false })
    .order("Batch_ID").range(offset, offset + orderPageSize - 1).abortSignal(signal).returns<PurchaseOrder[]>();
  if (error) throw error;
  if (count === null || data.length !== Math.max(0, Math.min(orderPageSize, count - offset))) {
    throw new Error("Incomplete purchase order page.");
  }
  return { orders: data, count };
}
