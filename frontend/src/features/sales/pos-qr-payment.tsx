"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, QrCode } from "lucide-react";
import { toDataURL } from "qrcode";
import { Modal } from "@/components/ui";
import { money } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import { PosCustomerPayment } from "./pos-customer-payment";
import type { InvoiceDraft, InvoiceQuote } from "./pos-invoice-model";
import { readQrPayment, startQrPayment, type QrPayment } from "./pos-qr-api";
import styles from "./point-of-sale.module.css";

const views = {
  waiting: "Scan the QR code and confirm on the payment page.",
  scanned: "Customer confirmed.",
  confirmed: "Sale confirmed.",
  expired: "This QR code has expired.",
  out_of_stock: "Not enough stock for the items and quantities in this bill.",
  quote_changed: "Price or promotion changed. Review the updated bill.",
} as const;

export function PosQrPayment({ invoiceId, receiptKey, draft, quote, names, onClose, onSaved, onQuoteChanged, onStockUnavailable, describeError }: {
  invoiceId: string; receiptKey: string; draft: InvoiceDraft; quote: InvoiceQuote; names: string[];
  onClose: () => void; onSaved: (receiptKey: string) => void; onQuoteChanged: (next: InvoiceQuote) => void;
  onStockUnavailable: () => void;
  describeError: (error: string) => string;
}) {
  const { t } = useLanguage();
  const [payment, setPayment] = useState<QrPayment>();
  const [previewToken, setPreviewToken] = useState<string>();
  const [qrImage, setQrImage] = useState("");
  const [qrError, setQrError] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const action = useRef<AbortController | undefined>(undefined);
  const scanToken = payment?.status === "waiting" ? payment.scanToken : undefined;
  const status = payment?.status;

  useEffect(() => {
    const request = new AbortController();
    void startQrPayment(invoiceId, draft, quote, request.signal).then(next => {
      if (!request.signal.aborted) setPayment(next);
    }, (cause: unknown) => {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not start QR checkout.");
    });
    return () => request.abort();
  }, [invoiceId, draft, quote, attempt]);

  useEffect(() => {
    if (!scanToken) return;
    let current = true;
    const { hostname, origin } = window.location;
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
    const configuredOrigin = process.env.NEXT_PUBLIC_POS_QR_ORIGIN;
    let url = new URL("/pos/scan/", origin);
    if (configuredOrigin) {
      try {
        const network = new URL(configuredOrigin);
        if (network.protocol === "https:" || (loopback && network.protocol === "http:")) {
          url = new URL("/pos/scan/", network.origin);
        }
      } catch {
        // If the configured address is invalid, the current origin still works on this device.
      }
    }
    url.hash = scanToken;
    void toDataURL(url.href, { width: 240, margin: 4 }).then(image => {
      if (current) setQrImage(image);
    }, () => {
      if (current) setQrError(true);
    });
    return () => { current = false; };
  }, [scanToken]);

  useEffect(() => {
    if (status !== "waiting" && status !== "scanned") return;
    const request = new AbortController();
    let timer: number;
    async function poll() {
      try {
        const next = await readQrPayment(invoiceId, request.signal);
        if (!request.signal.aborted) {
          setPayment(previous => previous?.status === "confirmed" || previous?.status === "out_of_stock" ||
            (previous?.status === "scanned" && next.status === "waiting") ? previous : next);
        }
      } catch {
        // Retry temporary connection errors on the next poll.
      } finally {
        if (!request.signal.aborted) timer = window.setTimeout(poll, 1500);
      }
    }
    timer = window.setTimeout(poll, 1500);
    return () => {
      request.abort();
      window.clearTimeout(timer);
    };
  }, [invoiceId, status]);

  useEffect(() => () => action.current?.abort(), []);

  function restart() {
    setPayment(undefined);
    setQrImage("");
    setQrError(false);
    setError("");
    setAttempt(value => value + 1);
  }

  function closePayment() {
    if (action.current) return;
    if (payment?.status === "confirmed") onSaved(payment.invoiceKey);
    if (payment?.status === "quote_changed") onQuoteChanged(payment.quote);
    if (payment?.status === "out_of_stock") onStockUnavailable();
    onClose();
  }

  async function confirmPayment() {
    if (payment?.status !== "scanned" || action.current) return;
    const request = new AbortController();
    action.current = request;
    setBusy(true);
    setError("");
    try {
      const next = await readQrPayment(invoiceId, request.signal, true);
      if (!request.signal.aborted) setPayment(next);
    } catch (cause) {
      if (!request.signal.aborted) {
        setError(cause instanceof Error ? describeError(cause.message) : "The POS checkout could not be completed.");
      }
    } finally {
      action.current = undefined;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  function closePreview() {
    setPreviewToken(undefined);
  }

  return <Modal title={previewToken ? "QR payment" : "Checkout"}
    description={previewToken ? undefined : payment?.status === "confirmed" ? payment.invoiceKey : receiptKey}
    onClose={previewToken ? closePreview : closePayment}>
    {previewToken ? <PosCustomerPayment token={previewToken} onBack={closePreview} /> : <div className={styles.qrPayment}>
      <div className={styles.paymentGrid}>
        <section className={styles.paymentSummary} aria-label={t("Items in this bill")}>
          <h3>{t("Items in this bill")}</h3>
          <ul className={styles.paymentLines}>
            {quote.items.map((line, index) => <li key={line.source + ":" + line.menuId}>
              <span>{line.quantity} × {names[index] ?? line.menuId}</span><strong>{money(line.net)}</strong>
            </li>)}
          </ul>
          <dl className={styles.totals}>
            <div><dt>{t("Subtotal (USD)")}</dt><dd>{money(quote.subtotal)}</dd></div>
            <div><dt>{t("Discount")}</dt><dd>{money(quote.discount)}</dd></div>
            <div className={styles.amountDue}><dt>{t("Bill total")}</dt><dd>{money(quote.net)}</dd></div>
          </dl>
        </section>

        <section className={styles.qrMethod} aria-label={t("QR payment")}>
          <h3><QrCode size={18} aria-hidden="true" />{t("QR payment")}</h3>
          {status === "waiting" && qrImage && <img className={styles.paymentQrImage} width={240} height={240}
            src={qrImage} alt={t("Checkout QR code")} />}
          {status === "confirmed" && <CircleCheck className={styles.paymentCheck} size={36} aria-hidden="true" />}
          {!payment && !error && <p role="status">{t("Preparing QR checkout…")}</p>}
          {status && <p role="status">{t(views[status])}</p>}
          <small>{t("Simulated payment")}</small>
          {status === "waiting" && qrError && <p>{t("Could not show the QR image.")}</p>}
          {scanToken && <button type="button" className="button compact" onClick={() => setPreviewToken(scanToken)}>
            {t("Open payment on this device")}
          </button>}
        </section>
      </div>

      {error && <p role="alert" className="notice warning">{t(error)}</p>}
      <div className="dialog-actions">
        <button className="button" type="button" disabled={busy} onClick={closePayment}>
          {t(status === "confirmed" ? "Done" : "Back to bill")}
        </button>
        {!payment && error && <button type="button" className="button" onClick={restart}>{t("Retry")}</button>}
        {status === "waiting" && <button className="button primary" type="button" disabled>{t("Save sale bill")}</button>}
        {status === "scanned" && <button className="button primary" type="button" disabled={busy}
          onClick={() => void confirmPayment()}>{t(busy ? "Saving sale…" : "Save sale bill")}</button>}
        {status === "expired" && <button className="button primary" type="button" disabled={busy} onClick={restart}>
          {t("Generate new QR")}
        </button>}
      </div>
    </div>}
  </Modal>;
}
