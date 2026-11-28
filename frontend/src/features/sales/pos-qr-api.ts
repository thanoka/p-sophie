import { getSupabaseClient } from "@/lib/supabase";
import { isScanToken } from "./pos-customer-payment-api";
import { invoiceArguments, parseQuote, type InvoiceDraft, type InvoiceQuote } from "./pos-invoice-model";

export type QrPayment =
  | { status: "waiting"; scanToken: string }
  | { status: "scanned" | "expired" | "out_of_stock" }
  | { status: "confirmed"; invoiceKey: string }
  | { status: "quote_changed"; quote: InvoiceQuote };

function parsePayment(value: unknown): QrPayment {
  const payment = value as QrPayment | null;
  if (payment?.status === "scanned" || payment?.status === "expired" || payment?.status === "out_of_stock") return payment;
  if (payment?.status === "waiting" && typeof payment.scanToken === "string" && isScanToken(payment.scanToken)) return payment;
  if (payment?.status === "confirmed" && typeof payment.invoiceKey === "string" && payment.invoiceKey) return payment;
  if (payment?.status === "quote_changed") return { status: payment.status, quote: parseQuote(payment.quote) };
  throw new Error("Invalid QR checkout response.");
}

export async function startQrPayment(id: string, draft: InvoiceDraft, quote: InvoiceQuote, signal: AbortSignal) {
  const { data, error } = await getSupabaseClient().rpc("sales_pos_qr_start", {
    bill_id: id, ...invoiceArguments(draft), expected_quote: quote,
  }).abortSignal(signal);
  if (error?.code === "PGRST202") throw new Error("QR checkout has not been installed in Supabase yet.");
  if (error) throw new Error(error.message);
  return parsePayment(data);
}

export async function readQrPayment(id: string, signal: AbortSignal, confirm = false) {
  const { data, error } = await getSupabaseClient().rpc("sales_pos_qr_status", { bill_id: id, confirm }).abortSignal(signal);
  if (error) throw new Error(error.message);
  return parsePayment(data);
}
