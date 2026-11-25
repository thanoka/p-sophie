"use client";
import { purchaseBalance, type ConfirmedPurchase } from "./purchase-lifecycle";
import { Panel } from "@/components/ui";
import { useLanguage } from "@/lib/language";
export function PurchaseLifecycleAvailability({ confirmed }: { confirmed?: ConfirmedPurchase } = {}) {
  const balance = confirmed ? purchaseBalance(confirmed) : null;
  const { language } = useLanguage();
  const c = (en: string, th: string) => language === "th" ? th : en;
  return <Panel title={c("Advice and purchase-order tracking", "\u0e15\u0e34\u0e14\u0e15\u0e32\u0e21\u0e04\u0e33\u0e41\u0e19\u0e30\u0e19\u0e33\u0e41\u0e25\u0e30\u0e43\u0e1a\u0e2a\u0e31\u0e48\u0e07\u0e0b\u0e37\u0e49\u0e2d")}>
    <div className="form-stack panel-form">
      {confirmed && balance && <p role="status">{confirmed.candidate.mode.toUpperCase()} ? {balance.refreshRequired ? c("Advice refresh required", "\u0e15\u0e49\u0e2d\u0e07\u0e04\u0e33\u0e19\u0e27\u0e13\u0e04\u0e33\u0e41\u0e19\u0e30\u0e19\u0e33\u0e43\u0e2b\u0e21\u0e48") : c("Ordered", "\u0e2a\u0e31\u0e48\u0e07\u0e0b\u0e37\u0e49\u0e2d\u0e41\u0e25\u0e49\u0e27")} ? PO: {confirmed.poId} ? {c("Received", "\u0e23\u0e31\u0e1a\u0e41\u0e25\u0e49\u0e27")}: {balance.received} ? {c("Remaining", "\u0e04\u0e07\u0e04\u0e49\u0e32\u0e07")}: {balance.open} {confirmed.candidate.unit}</p>}
      <p className="notice warning" id="purchase-write-limitations">{c(
        "Read-only: PO creation, actual receipts and cancellations are disabled until database idempotency, quantity tracking and manager permissions are verified. Demo documents do not create orders or mark advice as ordered.",
        "\u0e2d\u0e48\u0e32\u0e19\u0e44\u0e14\u0e49\u0e2d\u0e22\u0e48\u0e32\u0e07\u0e40\u0e14\u0e35\u0e22\u0e27: \u0e22\u0e31\u0e07\u0e44\u0e21\u0e48\u0e40\u0e1b\u0e34\u0e14\u0e2a\u0e23\u0e49\u0e32\u0e07 PO \u0e23\u0e31\u0e1a\u0e2a\u0e34\u0e19\u0e04\u0e49\u0e32 \u0e2b\u0e23\u0e37\u0e2d\u0e22\u0e01\u0e40\u0e25\u0e34\u0e01 \u0e08\u0e19\u0e01\u0e27\u0e48\u0e32\u0e08\u0e30\u0e22\u0e37\u0e19\u0e22\u0e31\u0e19\u0e01\u0e32\u0e23\u0e1b\u0e49\u0e2d\u0e07\u0e01\u0e31\u0e19\u0e0b\u0e49\u0e33 \u0e22\u0e2d\u0e14\u0e23\u0e31\u0e1a\u0e08\u0e23\u0e34\u0e07 \u0e41\u0e25\u0e30\u0e2a\u0e34\u0e17\u0e18\u0e34\u0e4c\u0e1c\u0e39\u0e49\u0e08\u0e31\u0e14\u0e01\u0e32\u0e23 \u0e40\u0e2d\u0e01\u0e2a\u0e32\u0e23 Demo \u0e44\u0e21\u0e48\u0e43\u0e0a\u0e48 PO \u0e08\u0e23\u0e34\u0e07")}</p>
      <div className="form-end" aria-describedby="purchase-write-limitations">
        <button type="button" className="button" disabled>{c("Create confirmed PO", "\u0e2a\u0e23\u0e49\u0e32\u0e07 PO")}</button>
        <button type="button" className="button" disabled>{c("Confirm actual receipt", "\u0e22\u0e37\u0e19\u0e22\u0e31\u0e19\u0e23\u0e31\u0e1a\u0e08\u0e23\u0e34\u0e07")}</button>
        <button type="button" className="button" disabled>{c("Cancel outstanding quantity", "\u0e22\u0e01\u0e40\u0e25\u0e34\u0e01\u0e22\u0e2d\u0e14\u0e04\u0e49\u0e32\u0e07")}</button>
      </div>
      <p>{c("A cancellation requires fresh stock, demand and all remaining open POs before new advice. A planned receipt date does not confirm receipt.",
        "\u0e2b\u0e25\u0e31\u0e07\u0e22\u0e01\u0e40\u0e25\u0e34\u0e01\u0e15\u0e49\u0e2d\u0e07\u0e15\u0e23\u0e27\u0e08\u0e2a\u0e15\u0e47\u0e2d\u0e01 \u0e04\u0e27\u0e32\u0e21\u0e15\u0e49\u0e2d\u0e07\u0e01\u0e32\u0e23 \u0e41\u0e25\u0e30 PO \u0e04\u0e07\u0e04\u0e49\u0e32\u0e07\u0e43\u0e2b\u0e21\u0e48 \u0e27\u0e31\u0e19\u0e23\u0e31\u0e1a\u0e15\u0e32\u0e21\u0e41\u0e1c\u0e19\u0e44\u0e21\u0e48\u0e43\u0e0a\u0e48\u0e01\u0e32\u0e23\u0e22\u0e37\u0e19\u0e22\u0e31\u0e19\u0e23\u0e31\u0e1a\u0e08\u0e23\u0e34\u0e07")}</p>
    </div>
  </Panel>;
}
