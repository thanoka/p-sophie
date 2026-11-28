"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, Landmark } from "lucide-react";
import { isScanToken, readCustomerQrPayment, type CustomerQrPayment } from "./pos-customer-payment-api";
import { money } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import styles from "./point-of-sale.module.css";

export function PosCustomerPayment({ token, onBack }: { token: string; onBack?: () => void }) {
  const { t } = useLanguage();
  const [payment, setPayment] = useState<CustomerQrPayment>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const activeRequest = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    if (!isScanToken(token)) {
      setPayment({ status: "unavailable" });
      return;
    }

    const request = new AbortController();
    void readCustomerQrPayment(token, request.signal).then(result => {
      if (!request.signal.aborted) setPayment(result);
    }, () => {
      if (!request.signal.aborted) setError("Could not load these payment details.");
    });
    return () => request.abort();
  }, [token, attempt]);

  useEffect(() => () => activeRequest.current?.abort(), []);

  async function confirm() {
    if (payment?.status !== "ready" || activeRequest.current) return;
    const request = new AbortController();
    activeRequest.current = request;
    setBusy(true);
    setError("");

    try {
      const result = await readCustomerQrPayment(token, request.signal, true);
      if (!request.signal.aborted) setPayment(result);
    } catch {
      if (!request.signal.aborted) setError("Could not confirm this payment.");
    } finally {
      activeRequest.current = undefined;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  const amount = payment && "total" in payment ? payment.total : undefined;
  const receipt = payment && "invoiceKey" in payment ? payment.invoiceKey : undefined;

  return <section className={onBack ? styles.embeddedCustomerPayment : styles.customerPayment}
    aria-labelledby={onBack ? undefined : "customer-payment-title"}>
    <div className={styles.customerPaymentHeader}>
      <span className={styles.customerPaymentIcon}><Landmark size={24} aria-hidden="true" /></span>
      <div>
        <span className={styles.customerPaymentTag}>{t("Simulated payment")}</span>
        {!onBack && <h1 id="customer-payment-title">{t("QR payment")}</h1>}
      </div>
    </div>
    {!payment && !error && <p role="status">{t("Checking QR code…")}</p>}
    {receipt && <>
      <div className={styles.customerPaymentAmount}>
        {amount !== undefined && <><span>{t("Bill total")}</span><strong>{money(amount)}</strong><small>USD</small></>}
        <dl><div><dt>{t("Merchant")}</dt><dd>StockSophie</dd></div>
          <div><dt>{t("Receipt number")}</dt><dd>{receipt}</dd></div></dl>
      </div>
    </>}
    {payment?.status === "confirmed" && <p className={styles.customerPaymentSuccess} role="status">
      <CircleCheck size={21} aria-hidden="true" />{t("Payment confirmed.")}
    </p>}
    {payment?.status === "quote_changed" && <p role="status">{t(payment.reason === "out_of_stock"
      ? "Some items are out of stock. Ask the cashier to adjust the bill."
      : "This bill has changed. Ask the cashier to open checkout again.")}</p>}
    {payment?.status === "unavailable" && <p role="status">{t("This QR code is invalid or expired.")}</p>}
    {error && <p role="alert" className="notice warning">{t(error)}</p>}
    {payment?.status === "ready" && <button className="button primary" type="button" disabled={busy} onClick={() => void confirm()}>
      {t(busy ? "Confirming payment…" : "Confirm customer payment")}
    </button>}
    {!payment && error && <button className="button" type="button" onClick={() => {
      setError("");
      setAttempt(value => value + 1);
    }}>{t("Retry")}</button>}
    {onBack && <button className="button" type="button" onClick={onBack}>{t("Back to bill")}</button>}
  </section>;
}
