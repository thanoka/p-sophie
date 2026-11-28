"use client";

import { useSyncExternalStore } from "react";
import { PosCustomerPayment } from "@/features/sales/pos-customer-payment";
import styles from "@/features/sales/point-of-sale.module.css";

function subscribe(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}

function readToken() {
  return window.location.hash.slice(1);
}

function readServerToken() {
  return "";
}

export default function PosScanPage() {
  const token = useSyncExternalStore(subscribe, readToken, readServerToken);

  return <main className={styles.posScanPage}>
    <PosCustomerPayment key={token} token={token} />
  </main>;
}
