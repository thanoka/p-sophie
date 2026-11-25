export const stockColumns = [
  "Date", "SKU_ID", "SKU_Name", "Base_Unit", "Opening_Stock", "Stock_In",
  "Usage", "Waste_Usage", "Closing_Stock", "FIFO_Batch_ID", "FIFO_Receipt_Date", "FIFO_Expiry_Date",
] as const;

export const ingredientColumns = [
  "SKU_ID", "SKU_Name", "Category", "Supplier_Name", "Buy_Unit", "Base_Unit",
  "Multiplier_To_Base", "Cost_Per_Base_Unit", "Lead_Time_Days", "Storage_Type",
] as const;

export const lotUsageColumns = ["Date", "SKU_ID", "Batch_ID", "POS_Usage"] as const;

export type ReceiptBatch = {
  id: string;
  ingredientId: string;
  quantity: number;
  expiry: string;
  receivedOn?: string;
  receivedQuantity?: number;
  orderId?: string;
};

export function validReceipt(batch: ReceiptBatch, today: string, limit: number, step: number) {
  const validDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  const { quantity, receivedOn, expiry } = batch;
  return typeof receivedOn === "string" && validDate(receivedOn) && receivedOn <= today &&
    validDate(expiry) && expiry >= receivedOn && Number.isFinite(quantity) &&
    quantity >= step && quantity <= limit && Math.abs(quantity / step - Math.round(quantity / step)) < 1e-7;
}
