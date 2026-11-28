"use client";

import { useEffect, useState } from "react";
import { Badge, Empty, Field, Panel, TableScroll } from "@/components/ui";
import { isDate, money, number } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import { useSales } from "./sales-provider";
import { readPosBills, type OpenPosBill, type PaidPosBill, type PosBills as BillData } from "./pos-bills-api";
import styles from "./point-of-sale.module.css";

export function PosBills({ onEdit }: { onEdit: (bill: OpenPosBill) => void }) {
  const { t, formatDate } = useLanguage();
  const { bangkokTime, state } = useSales();
  const today = bangkokTime.slice(0, 10);
  const [pickedDate, setPickedDate] = useState<string>();
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ date: string; data?: BillData; error?: string }>();
  const [selected, setSelected] = useState<PaidPosBill>();
  const date = pickedDate ?? today;
  const current = result?.date === date ? result : undefined;
  const menu = new Map(state.menu.map(item => [item.id, item.name]));
  const promotions = new Map(state.campaigns.map(item => [item.id, item.name]));

  useEffect(() => {
    if (!isDate(date)) return;
    const controller = new AbortController();
    void readPosBills(date, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ date, data });
    }, (error: unknown) => {
      if (!controller.signal.aborted) setResult({ date, error: error instanceof Error ? error.message : "Could not load bills." });
    });
    return () => controller.abort();
  }, [date, version]);

  function refresh() {
    setResult(undefined);
    setVersion(previous => previous + 1);
  }

  const dateControl = <Field label={t("Date")}><input type="date" value={date} onChange={event => {
    setPickedDate(event.target.value);
    setSelected(undefined);
  }} /></Field>;

  if (!isDate(date) || !current?.data) return <Panel title="Bills" actions={dateControl}>
    {!isDate(date) ? <Empty message="Choose a date to view bills." />
      : current?.error ? <div className="panel-form form-stack">
        <p className="notice warning" role="alert">{t(current.error)}</p>
        <button type="button" className="button" onClick={refresh}>{t("Retry")}</button>
      </div> : <p className="empty" role="status">{t("Loading bills…")}</p>}
  </Panel>;

  return <div className={styles.billWorkspace}>
    <Panel title="Open bills" actions={<button type="button" className="button compact" onClick={refresh}>{t("Refresh")}</button>}>
      {current.data.open.length ? <TableScroll label={t("Open bills")}><table>
        <thead><tr><th>{t("Receipt number")}</th><th>{t("Channel")}</th><th>{t("Items in this bill")}</th><th>{t("Actions")}</th></tr></thead>
        <tbody>{current.data.open.map(bill => <tr key={bill.id}>
          <td>{bill.invoiceKey}</td><td>{t(bill.draft.channel)}</td>
          <td>{[
            ...bill.draft.items.map(item => `${menu.get(item.menuId) ?? item.menuId} × ${number(item.quantity)}`),
            ...(bill.draft.promotionId ? [promotions.get(bill.draft.promotionId) ?? bill.draft.promotionId] : []),
          ].join(", ") || "—"}</td>
          <td><button type="button" className="button compact" onClick={() => onEdit(bill)}>{t("Open bill")}</button></td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message="No open bills." />}
    </Panel>
    <Panel title="Paid bills" actions={dateControl}>
      {current.data.paid.length ? <TableScroll label={t("Paid bills")}><table>
        <thead><tr><th>{t("Receipt number")}</th><th>{t("Store time")}</th><th>{t("Payment method")}</th>
          <th className="numeric">{t("Bill total")}</th><th>{t("Actions")}</th></tr></thead>
        <tbody>{current.data.paid.map(bill => <tr key={bill.id}>
          <td>{bill.invoiceKey}</td><td>{formatDate(bill.soldAt.slice(0, 10), true)} {bill.soldAt.slice(11, 16)}</td>
          <td><Badge tone="green">{t(bill.paymentMethod === "cash" ? "Cash" : bill.paymentMethod === "qr" ? "QR payment" : "Recorded")}</Badge></td>
          <td className="numeric">{money(bill.quote.net)}</td>
          <td><button type="button" className="button compact" aria-expanded={selected?.id === bill.id}
            onClick={() => setSelected(selected?.id === bill.id ? undefined : bill)}>{t("View bill")}</button></td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message="No paid bills for this date." />}
    </Panel>
    {selected && selected.soldAt.startsWith(date) && <Panel title={selected.invoiceKey} actions={
      <button type="button" className="button compact" onClick={() => setSelected(undefined)}>{t("Close")}</button>
    }>
      <TableScroll label={t("Items in this bill")}><table>
        <thead><tr><th>{t("Menu item")}</th><th className="numeric">{t("Qty")}</th>
          <th className="numeric">{t("Unit price")}</th><th className="numeric">{t("Discount")}</th><th className="numeric">{t("Bill total")}</th></tr></thead>
        <tbody>{selected.quote.items.map((item, index) => <tr key={`${item.menuId}/${index}`}>
          <td>{menu.get(item.menuId) ?? item.menuId}</td><td className="numeric">{number(item.quantity)}</td>
          <td className="numeric">{money(item.unitPrice)}</td><td className="numeric">{money(item.discount)}</td>
          <td className="numeric">{money(item.net ?? item.quantity * item.unitPrice - item.discount)}</td>
        </tr>)}</tbody>
      </table></TableScroll>
      <p className="panel-form"><strong>{t("Bill total")} {money(selected.quote.net)}</strong></p>
    </Panel>}
  </div>;
}
