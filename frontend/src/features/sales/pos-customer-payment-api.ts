export function isScanToken(token: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token);
}

export type CustomerQrPayment =
  | { status: "ready"; invoiceKey: string; total: number }
  | { status: "confirmed"; invoiceKey: string; total?: number }
  | { status: "unavailable" }
  | { status: "quote_changed"; reason?: "out_of_stock" };

export async function readCustomerQrPayment(token: string, signal: AbortSignal, confirm = false): Promise<CustomerQrPayment> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase is not configured for QR checkout.");

  // The QR token grants access to this bill. Guests have no POS session.
  const headers = new Headers({ apikey: key, "Content-Type": "application/json" });
  if (!key.startsWith("sb_publishable_")) headers.set("Authorization", `Bearer ${key}`);

  const request = new AbortController();
  const cancel = () => request.abort();
  if (signal.aborted) cancel();
  signal.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(cancel, 12000);
  let payment: CustomerQrPayment | null;

  try {
    const response = await fetch(new URL("/rest/v1/rpc/sales_pos_qr_customer", url), {
      method: "POST",
      headers,
      body: JSON.stringify({ token, confirm }),
      signal: request.signal,
      credentials: "omit",
    });
    if (!response.ok) throw new Error("Customer checkout request failed.");
    payment = await response.json();
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
  }
  if (payment?.status === "unavailable" || payment?.status === "quote_changed") return payment;
  if (payment?.status === "ready" && typeof payment.invoiceKey === "string" && Number.isFinite(payment.total)) return payment;
  if (payment?.status === "confirmed" && typeof payment.invoiceKey === "string" &&
    (payment.total === undefined || Number.isFinite(payment.total))) return payment;
  throw new Error("Invalid customer checkout response.");
}
