import type { SupabaseClient } from "@supabase/supabase-js";
import { isDate, type Zone } from "@/lib/demo";

type StockRow = {
  SKU_ID: string;
  SKU_Name: string;
  Base_Unit: string;
  Opening_Stock: number | string;
  Stock_In: number | string;
  Usage: number | string;
  Waste_Usage: number | string;
  Closing_Stock: number | string;
  FIFO_Batch_ID: string | null;
  FIFO_Receipt_Date: string | null;
  FIFO_Expiry_Date: string | null;
};

type CatalogRow = { SKU_ID: string; Supplier_Name: string; Storage_Type: string };

export type StockItem = {
  id: string;
  name: string;
  unit: string;
  supplier: string;
  storageType: string;
  zone: Zone | null;
  opening: number;
  received: number;
  used: number;
  wasted: number;
  closing: number;
  fifoBatchId: string | null;
  fifoReceipt: string | null;
  fifoExpiry: string | null;
};

export type StockSnapshot = { date: string; items: StockItem[] };

const storageZones: ReadonlyMap<string, Zone> = new Map([
  ["normal temperature", "Dry"], ["dry", "Dry"],
  ["chilled", "Chilled"], ["freeze", "Frozen"], ["frozen", "Frozen"],
]);

function stockQuantity(value: number | string) {
  const quantity = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof quantity !== "number" || !Number.isFinite(quantity)) throw new Error("Invalid stock quantity.");
  return quantity;
}

function stockDate(value: string | null) {
  if (!value) return null;
  const date = value.slice(0, 10);
  if (!isDate(date)) throw new Error("Invalid stock date.");
  return date;
}

export async function loadStockSnapshot(client: SupabaseClient, date: string, latest: boolean, signal: AbortSignal): Promise<StockSnapshot | null> {
  let snapshotDate = date;
  if (latest) {
    const { data, error } = await client.from("SKU").select("Date").lte("Date", date)
      .order("Date", { ascending: false }).limit(1).abortSignal(signal).maybeSingle();
    if (error) throw error;
    const latestDate = stockDate(data?.Date ?? null);
    if (!latestDate) return null;
    snapshotDate = latestDate;
  }

  const [stock, catalog] = await Promise.all([
    client.from("SKU")
      .select("SKU_ID,SKU_Name,Base_Unit,Opening_Stock,Stock_In,Usage,Waste_Usage,Closing_Stock,FIFO_Batch_ID,FIFO_Receipt_Date,FIFO_Expiry_Date", { count: "exact" })
      .eq("Date", snapshotDate).order("SKU_ID").abortSignal(signal).returns<StockRow[]>(),
    client.from("SKU_Master").select("SKU_ID,Supplier_Name,Storage_Type", { count: "exact" })
      .order("SKU_ID").abortSignal(signal).returns<CatalogRow[]>(),
  ]);
  if (stock.error) throw stock.error;
  if (catalog.error) throw catalog.error;
  if (!stock.data.length) return null;
  if (!catalog.data.length) throw new Error("SKU catalog is unavailable.");
  if (stock.count !== stock.data.length || catalog.count !== catalog.data.length) throw new Error("The stock query returned an incomplete result.");

  const catalogBySku = new Map(catalog.data.map(row => [row.SKU_ID, row]));
  const items = stock.data.map(row => {
    const sku = catalogBySku.get(row.SKU_ID);
    if (!sku) throw new Error("A stock row is missing its SKU catalog entry.");
    return {
      id: row.SKU_ID, name: row.SKU_Name, unit: row.Base_Unit, supplier: sku.Supplier_Name,
      storageType: sku.Storage_Type, zone: storageZones.get(sku.Storage_Type?.trim().toLowerCase()) ?? null,
      opening: stockQuantity(row.Opening_Stock), received: stockQuantity(row.Stock_In), used: stockQuantity(row.Usage),
      wasted: stockQuantity(row.Waste_Usage), closing: stockQuantity(row.Closing_Stock),
      fifoBatchId: row.FIFO_Batch_ID || null, fifoReceipt: stockDate(row.FIFO_Receipt_Date), fifoExpiry: stockDate(row.FIFO_Expiry_Date),
    };
  });
  return { date: snapshotDate, items };
}
