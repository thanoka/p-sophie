import { getSupabaseClient } from "@/lib/supabase";
import { invoiceArguments, parseQuote, type InvoiceDraft, type InvoiceQuote } from "./pos-invoice-model";

export type OpenPosBill = {
  id: string;
  invoiceKey: string;
  draft: InvoiceDraft;
  revision: number;
  updatedAt: string;
};

export type PaidPosBill = {
  id: string;
  invoiceKey: string;
  soldAt: string;
  quote: InvoiceQuote;
  paymentMethod: "cash" | "qr" | null;
};

export type PosBills = { open: OpenPosBill[]; paid: PaidPosBill[] };

const billInstallError = "The bill workspace has not been installed in Supabase yet.";

export async function readPosBills(date: string, signal: AbortSignal): Promise<PosBills> {
  const { data, error } = await getSupabaseClient().rpc("sales_pos_read_bills", { paid_date: date }).abortSignal(signal);
  if (error) throw new Error(error.code === "PGRST202" ? billInstallError : error.message);
  if (!data || !Array.isArray(data.open) || !Array.isArray(data.paid)) throw new Error("Could not load bills.");
  return data as PosBills;
}

export async function savePosBill(id: string, draft: InvoiceDraft, revision: number): Promise<OpenPosBill> {
  const { data, error } = await getSupabaseClient().rpc("sales_pos_save_bill", {
    bill_id: id, ...invoiceArguments(draft), expected_revision: revision,
  });
  if (error) throw new Error(error.code === "PGRST202" ? billInstallError : error.message);
  if (data?.id !== id || typeof data.invoiceKey !== "string" || !Number.isInteger(data.revision)) {
    throw new Error("Could not save the bill.");
  }
  return data as OpenPosBill;
}

type CashCheckout =
  | { status: "saved"; invoiceKey: string }
  | { status: "quote_changed"; quote: InvoiceQuote }
  | { status: "out_of_stock" };

export async function takePosCash(bill: OpenPosBill, quote: InvoiceQuote): Promise<CashCheckout> {
  const { data, error } = await getSupabaseClient().rpc("sales_pos_take_cash", {
    bill_id: bill.id, expected_revision: bill.revision, expected_quote: quote,
  });
  if (error) throw new Error(error.code === "PGRST202" ? billInstallError : error.message);
  if (data?.status === "saved" && typeof data.invoiceKey === "string") return data;
  if (data?.status === "quote_changed") return { status: "quote_changed", quote: parseQuote(data.quote) };
  if (data?.status === "out_of_stock") return { status: "out_of_stock" };
  throw new Error("Could not complete cash checkout.");
}
