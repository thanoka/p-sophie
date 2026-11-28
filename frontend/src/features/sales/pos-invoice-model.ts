export function invoiceArguments(draft: InvoiceDraft) {
  return { items: draft.items, channel: draft.channel, promotion_id: draft.promotionId, preset_count: draft.presetCount };
}

export function parseQuote(value: unknown): InvoiceQuote {
  const quote = value as InvoiceQuote | null;
  if (!quote || !Array.isArray(quote.items)
    || ![quote.subtotal, quote.discount, quote.net].every(Number.isFinite)) {
    throw new Error("Supabase returned an invalid sale price.");
  }
  return quote;
}

export const saleChannels = ["Dine-in", "Takeaway", "Delivery"] as const;
export type SaleChannel = typeof saleChannels[number];
export type InvoiceItem = { menuId: string; quantity: number };
export type InvoiceDraft = { items: InvoiceItem[]; channel: SaleChannel; promotionId: string | null; presetCount: number };
export type PosOffer = {
  id: string;
  name: string;
  kind: "Item percent" | "Bundle percent" | "Order percent" | "Fixed off";
  percent: number | null;
  fixedAmount: number | null;
  minimum: number;
  items: InvoiceItem[];
};
export type InvoiceQuote = {
  items: (InvoiceItem & { source: "menu" | "promotion"; unitPrice: number; subtotal: number; discount: number; net: number })[];
  subtotal: number;
  discount: number;
  net: number;
  issue: "unavailable" | "minimum" | "bundle" | "items" | "preset" | null;
  promotion: PosOffer | null;
};
