import type { ReceiptBatch } from "../inventory";

export const purchaseColumns = [
  "Batch_ID", "SKU_ID", "Supplier_Name", "Order_Date", "Receipt_Date", "Expiry_Date",
  "Purchase_Units", "Qty_Base", "Purchase_Cost_USD", "Status",
] as const;

export type PurchaseOrder = {
  id: string;
  ingredientId: string;
  quantity: number;
  receivedQuantity?: number;
  status: "Approved" | "Received" | "Cancelled";
};

export function outstandingQuantity(order: PurchaseOrder) {
  return order.status === "Approved" ? Math.max(0, Math.round((order.quantity - (order.receivedQuantity ?? 0)) * 100) / 100) : 0;
}

export function receivePurchase<T extends PurchaseOrder, B extends ReceiptBatch>(orders: T[], batches: B[], orderId: string, batch: B) {
  const order = orders.find(item => item.id === orderId);
  if (!order || order.ingredientId !== batch.ingredientId || batch.quantity <= 0 ||
    !Number.isFinite(batch.quantity) || batch.quantity > outstandingQuantity(order) ||
    batches.some(item => item.id === batch.id)) return null;

  const left = Math.round((outstandingQuantity(order) - batch.quantity) * 100) / 100;
  const status: PurchaseOrder["status"] = left === 0 ? "Received" : "Approved";
  return {
    orders: orders.map(item => item.id === orderId ? {
      ...item, status, receivedQuantity: Math.round((order.quantity - left) * 100) / 100,
    } : item),
    batches: [...batches, batch],
  };
}
