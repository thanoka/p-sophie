"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Badge, Empty, Field, Panel, Select, TableScroll } from "@/components/ui";
import { isDate, money, number } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";
import { loadPurchaseOrders, orderPageSize, type LiveSupplier, type PurchaseOrderPage, type PurchaseOrderRequest } from "./data";
import styles from "./purchasing.module.css";

const firstPage: PurchaseOrderRequest = { page: 0, batchId: "", supplier: "", status: "", orderedOn: "" };

export function PurchaseOrderList({ suppliers }: { suppliers?: LiveSupplier[] }) {
  const { t, formatDate } = useLanguage();
  const [request, setRequest] = useState(firstPage);
  const [response, setResponse] = useState<{ request: PurchaseOrderRequest; result: PurchaseOrderPage | "failed" }>();
  const result = response?.request === request ? response.result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const result = await loadPurchaseOrders(getSupabaseClient(), request, signal);
        if (!signal.aborted) setResponse({ request, result });
      } catch {
        if (!signal.aborted) setResponse({ request, result: "failed" });
      }
    }
    void load();
    return () => controller.abort();
  }, [request]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setRequest({
      page: 0,
      batchId: String(fields.get("batch") ?? "").trim(),
      supplier: String(fields.get("supplier") ?? ""),
      status: String(fields.get("status") ?? ""),
      orderedOn: String(fields.get("orderedOn") ?? ""),
    });
  }

  function displayDate(value: string | null) {
    if (!value) return "—";
    return isDate(value) ? formatDate(value, true) : value;
  }

  const data = result === "failed" ? undefined : result;
  const offset = request.page * orderPageSize;
  const end = offset + (data?.orders.length ?? 0);

  return <Panel title="Purchase orders">
    <form className={`filter-bar panel-filters ${styles.orderFilters}`} onSubmit={applyFilters}>
      <Field label="Batch ID"><input type="search" name="batch" placeholder="LOT-000001" /></Field>
      <Field label="Order date"><input type="date" name="orderedOn" /></Field>
      {suppliers && suppliers.length > 0 && <Field label="Supplier"><Select name="supplier" aria-label={t("Supplier")}>
        <option value="">{t("All suppliers")}</option>
        {suppliers.map(supplier => <option key={supplier.name} value={supplier.name}>{supplier.name}</option>)}
      </Select></Field>}
      <Field label="Status"><Select name="status" aria-label={t("Status")}>
        <option value="">{t("All statuses")}</option>
        <option value="Open">{t("Open")}</option><option value="Received">{t("Received")}</option>
      </Select></Field>
      <button type="submit" className="button">{t("Apply filters")}</button>
    </form>

    {result === "failed" ? <div className={styles.orderPagination}>
      <p role="alert">{t("Could not load purchase orders from Supabase.")}</p>
      <button type="button" className="button compact" onClick={() => setRequest(current => ({ ...current, page: 0 }))}>{t("Retry")}</button>
    </div> : !data ? <p className="empty" role="status">{t("Loading purchase orders from Supabase…")}</p>
      : !data.orders.length ? <Empty message="No purchase orders match these filters." />
      : <TableScroll label={t("Purchase orders")}><table>
        <thead><tr>
          <th>{t("Ingredient / batch")}</th><th>{t("Supplier")}</th><th>{t("Order date")}</th><th>{t("Received on")}</th>
          <th className="numeric">{t("Quantity")}</th><th className="numeric">{t("Cost")}</th><th>{t("Status")}</th>
        </tr></thead>
        <tbody>{data.orders.map(order => <tr key={order.Batch_ID}>
          <td><span className="stacked-data">
            <strong>{order.SKU_Master?.SKU_Name || order.SKU_ID || "—"}</strong>
            <small>{[order.SKU_ID, order.Batch_ID].filter(Boolean).join(" · ")}</small>
          </span></td>
          <td>{order.Supplier_Name || "—"}</td>
          <td>{displayDate(order.Order_Date)}</td><td>{displayDate(order.Receipt_Date)}</td>
          <td className="numeric"><span className="stacked-data">
            <span>{order.Purchase_Units === null ? "—" : number(order.Purchase_Units)} {t(order.SKU_Master?.Buy_Unit ?? "")}</span>
            {order.Qty_Base !== null && order.SKU_Master?.Base_Unit && <small>{number(order.Qty_Base)} {t(order.SKU_Master.Base_Unit)}</small>}
          </span></td>
          <td className="numeric">{order.Purchase_Cost_USD === null ? "—" : money(order.Purchase_Cost_USD)}</td>
          <td>{order.Status ? <Badge tone={order.Status === "Received" ? "green" : order.Status === "Open" ? "amber" : "neutral"}>{t(order.Status)}</Badge> : "—"}</td>
        </tr>)}</tbody>
      </table></TableScroll>}

    {data && (data.count > orderPageSize || request.page > 0) && <div className={styles.orderPagination}>
      <span role="status">{t("Showing {1}–{2} of {3} orders", number(offset + 1), number(end), number(data.count))}</span>
      <div>
        <button type="button" className="button compact" disabled={request.page === 0} onClick={() => setRequest(current => ({ ...current, page: current.page - 1 }))}>{t("Previous")}</button>
        <button type="button" className="button compact" disabled={end >= data.count} onClick={() => setRequest(current => ({ ...current, page: current.page + 1 }))}>{t("Next")}</button>
      </div>
    </div>}
  </Panel>;
}
