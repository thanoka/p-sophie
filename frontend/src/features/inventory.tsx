"use client";

import { useRef, useState } from "react";
import { CalendarDays, Download, Package, Search, Table2, Warehouse } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, Field, Modal, PageHeading, Panel, Select, TableScroll, useRevealRow } from "@/components/ui";
import { addDays, daysUntil, downloadCsv, incomingSpace, localDate, money, number, onHand, restockQuantity, storageUsed, zones, type Ingredient, type Order, type Zone } from "@/lib/demo";
import { OperationsDatabaseLink } from "./operations/database-link";
import { ReceiveStock } from "./operations/receive-stock";
import { validReceipt } from "../../../backend/modules/operations/inventory";
import { outstandingQuantity, receivePurchase } from "../../../backend/modules/operations/purchasing";
import { StorageRoom } from "./storage-room";
import { DailyStock } from "./daily-stock";
import { WasteDialog } from "./waste-dialog";
import { useLanguage } from "@/lib/language";
import { supplierDisplayName } from "@/lib/suppliers";

type Tab = "Stock" | "Replenishments";
type InventoryDialog = { type: "stock"; ingredient: Ingredient; batchId?: string } | { type: "order"; ingredient: Ingredient } | { type: "receive"; order: Order } | { type: "waste"; batchId?: string } | { type: "direct" };

export function Inventory() {
  const { formatDate, t } = useLanguage();
  const { state, update, notify } = useDemo();
  const [mode, setMode] = useState<"rack" | "table" | "daily">("rack");
  const [rackZone, setRackZone] = useState<Zone>("Dry");
  const [tab, setTab] = useState<Tab>("Stock");
  const [query, setQuery] = useState("");
  const [zone, setZone] = useState("all");
  const [filter, setFilter] = useState("all");
  const [dialog, setDialog] = useState<InventoryDialog | null>(null);
  const close = () => setDialog(null);
  const findIngredient = (ingredientId: string) => state.ingredients.find(item => item.id === ingredientId)!;
  const stocked = state.ingredients.map(ingredient => {
    const batches = state.batches.filter(batch => batch.ingredientId === ingredient.id && batch.quantity > 0).sort((a, b) => a.expiry.localeCompare(b.expiry));
    const nextExpiry = batches[0]?.expiry;
    const quantity = onHand(ingredient.id, state.batches);
    const pending = state.orders.some(order => order.ingredientId === ingredient.id && order.status === "Approved");
    const order = pending ? 0 : restockQuantity(ingredient, state.batches);
    return { ingredient, nextExpiry, quantity, order, pending };
  });
  const stockRows = stocked.filter(({ ingredient, nextExpiry, order }) =>
    (zone === "all" || zone === ingredient.zone) &&
    ingredient.name.toLowerCase().includes(query.trim().toLowerCase()) &&
    (filter === "all" || (filter === "expiry" && nextExpiry && daysUntil(nextExpiry) <= 2) || (filter === "restock" && order > 0))
  );

  useRevealRow("stock-", () => { setMode("table"); setTab("Stock"); setQuery(""); setZone("all"); setFilter("all"); });
  useRevealRow("daily-stock", () => setMode("daily"));
  useRevealRow("replenishments", () => { setMode("table"); setTab("Replenishments"); });

  function exportStock() {
    if (tab === "Replenishments") {
      downloadCsv("stocksophie-replenishments.csv", [["Order", "Ingredient", "Ordered quantity", "Outstanding quantity", "Unit", "Status"],
        ...state.orders.map(row => [row.id, findIngredient(row.ingredientId).name, row.quantity, outstandingQuantity(row), findIngredient(row.ingredientId).unit, row.status])]);
    } else {
      downloadCsv("stocksophie-inventory.csv", [["Ingredient", "Zone", "On hand", "Unit", "Next expiry", "Suggested order"],
        ...stockRows.map(row => [row.ingredient.name, row.ingredient.zone, row.quantity, row.ingredient.unit, row.nextExpiry ?? "", row.order])]);
    }
    notify("Inventory report downloaded.");
  }

  return <>
    <PageHeading title={t("Storage room")} description={t("Manage dry, chilled, and frozen stock.")} actions={
      <><OperationsDatabaseLink section="inventory" />
      <button type="button" className="button" onClick={() => setDialog({ type: "direct" })}>{t("Receive stock")}</button>
      <div className="segmented inventory-view-toggle" role="group" aria-label={t("Storage view")}>
        <button type="button" aria-pressed={mode === "rack"} onClick={() => setMode("rack")}><Warehouse size={16} aria-hidden="true" />{t("Rack")}</button>
        <button type="button" aria-pressed={mode === "table"} onClick={() => setMode("table")}><Table2 size={16} aria-hidden="true" />{t("Table")}</button>
        <button type="button" aria-pressed={mode === "daily"} onClick={() => setMode("daily")}><CalendarDays size={16} aria-hidden="true" />{t("Daily stock")}</button>
      </div></>
    } />
    {mode === "rack" ? <StorageRoom zone={rackZone} onZone={setRackZone} onOpenBatch={({ batch, ingredient }) => setDialog({ type: "stock", ingredient, batchId: batch.id })} /> :
    mode === "daily" ? <DailyStock /> :
    <div id="inventory-activity" className="inventory-table-view" role="region" tabIndex={0} aria-label={t("Stock and replenishments")}><Panel title={t("Stock and replenishments")} actions={<button type="button" className="icon-button outline" title={t("Download inventory CSV")} aria-label={t("Download inventory CSV")} onClick={exportStock}><Download size={17} /></button>}>
      <div className="filter-bar panel-filters">
        <div className="segmented" aria-label={t("Inventory view")}>{(["Stock", "Replenishments"] as Tab[]).map(value => <button type="button" key={value} aria-pressed={value === tab} onClick={() => setTab(value)}>{t(value)}</button>)}</div>
      </div>
      {tab === "Stock" && <>
        <div className="filter-bar panel-filters">
          <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" placeholder={t("Search ingredients")} aria-label={t("Search ingredients")} value={query} onChange={event => setQuery(event.target.value)} /></div>
          <Select aria-label={t("Storage zone")} value={zone} onChange={event => setZone(event.target.value)}><option value="all">{t("All zones")}</option>{zones.map(value => <option key={value} value={value}>{t(value)}</option>)}</Select>
          <Select aria-label={t("Stock status")} value={filter} onChange={event => setFilter(event.target.value)}><option value="all">{t("All stock statuses")}</option><option value="expiry">{t("Expiry alerts")}</option><option value="restock">{t("Needs replenishment")}</option></Select>
        </div>
        {stockRows.length ? <TableScroll label={t("Stock on hand table")}><table>
          <thead><tr><th>{t("Ingredient")}</th><th>{t("Storage")}</th><th className="numeric">{t("Usable stock")}</th><th>{t("Next expiry")}</th><th>{t("Supplier")}</th><th><span className="sr-only">{t("Actions")}</span></th></tr></thead>
          <tbody>{stockRows.map(({ ingredient, nextExpiry, quantity, order, pending }) => <tr key={ingredient.id} id={`stock-${ingredient.id}`}>
            <td><button type="button" className="table-link text-button" onClick={() => setDialog({ type: "stock", ingredient })}>{ingredient.name}</button></td>
            <td>{t(ingredient.zone)}</td><td className="numeric">{number(quantity, 2)} {t(ingredient.unit)}</td>
            <td>{nextExpiry ? <Badge tone={daysUntil(nextExpiry) <= 1 ? "red" : daysUntil(nextExpiry) <= 2 ? "info" : "neutral"}>{daysUntil(nextExpiry) < 0 ? t("Expired") : formatDate(nextExpiry)}</Badge> : "—"}</td>
            <td><span className="stacked-data"><strong>{supplierDisplayName(ingredient.supplier, t)}</strong><small>{ingredient.leadDays}{t("-day lead time")}</small></span></td>
            <td className="row-action">{order > 0 ? <button type="button" className="button compact" onClick={() => setDialog({ type: "order", ingredient })} aria-label={t("Replenish {1}", ingredient.name)}>{t("Replenish")}</button> :
              pending ? <Badge tone="green">{t("On order")}</Badge> : <button type="button" className="button compact" onClick={() => setDialog({ type: "stock", ingredient })} aria-label={t("View {1} batches", ingredient.name)}>{t("Batches")}</button>}</td>
          </tr>)}</tbody>
        </table></TableScroll> : <Empty message={t("No ingredients match these filters.")} />}
      </>}
      {tab === "Replenishments" && (state.orders.length ? <TableScroll label={t("Replenishment orders table")}><span id="replenishments" /><table>
        <thead><tr><th>{t("Order")}</th><th>{t("Ingredient")}</th><th className="numeric">{t("Ordered quantity")}</th><th className="numeric">{t("Outstanding quantity")}</th><th>{t("Status")}</th><th><span className="sr-only">{t("Actions")}</span></th></tr></thead>
        <tbody>{state.orders.map(order => { const ingredient = findIngredient(order.ingredientId); return <tr key={order.id}>
          <td>{order.id}</td><td><span className="stacked-data"><strong>{ingredient.name}</strong><small>{supplierDisplayName(ingredient.supplier, t)}</small></span></td><td className="numeric">{number(order.quantity, 2)} {t(ingredient.unit)}</td>
          <td className="numeric">{number(outstandingQuantity(order), 2)} {t(ingredient.unit)}</td>
          <td><Badge tone={order.status === "Received" ? "green" : order.status === "Approved" ? "info" : "neutral"}>{t(order.status)}</Badge></td>
          <td className="row-action">{order.status === "Approved" && <div className="row-buttons"><button type="button" className="button compact" onClick={() => {
            update(previous => ({ ...previous, orders: previous.orders.map(row => row.id === order.id && row.status === "Approved" ? { ...row, status: "Cancelled" } : row) }));
            notify("Replenishment cancelled.");
          }}>{t("Cancel order")}</button><button type="button" className="button compact" onClick={() => setDialog({ type: "receive", order })}>{t("Receive")}</button></div>}</td>
        </tr>; })}</tbody>
      </table></TableScroll> : <Empty message={t("Approved replenishments will appear here. Open Stock to review reorder suggestions.")} />)}
    </Panel></div>}
    {dialog?.type === "stock" && <Modal title={dialog.ingredient.name} description={t("{1} · {2} storage", supplierDisplayName(dialog.ingredient.supplier, t), t(dialog.ingredient.zone))} onClose={close}>
      <ul className="dialog-list audit-list">{state.batches.filter(batch => batch.ingredientId === dialog.ingredient.id && (!dialog.batchId || batch.id === dialog.batchId)).sort((a, b) => a.expiry.localeCompare(b.expiry)).map(batch => <li key={batch.id}>
        <strong>{batch.id}</strong><span>{number(batch.quantity, 2)} {t(dialog.ingredient.unit)} {t("· Expires")} {formatDate(batch.expiry, true)}{batch.receivedOn && ` ${t("· Received {1}", formatDate(batch.receivedOn, true))}`}</span>
        {batch.quantity > 0 && <button type="button" className="button compact" onClick={() => setDialog({ type: "waste", batchId: batch.id })}>{t("Log waste from batch")}</button>}
      </li>)}</ul>
      <div className="dialog-actions"><button type="button" className="button" onClick={close}>{t("Done")}</button></div>
    </Modal>}
    {dialog?.type === "direct" && <ReceiveStock onClose={close} />}
    {dialog?.type === "waste" && <WasteDialog batchId={dialog.batchId} onClose={close} />}
    {dialog?.type === "order" && <OrderDialog ingredient={dialog.ingredient} onClose={close} onSaved={() => setTab("Replenishments")} />}
    {dialog?.type === "receive" && <OrderDialog order={dialog.order} ingredient={findIngredient(dialog.order.ingredientId)} onClose={close} />}
  </>;
}

function OrderDialog({ ingredient, order, onClose, onSaved }: { ingredient: Ingredient; order?: Order; onClose: () => void; onSaved?: () => void }) {
  const { t } = useLanguage();
  const { state, update, notify } = useDemo();
  const zone = zones.find(value => value === ingredient.zone)!;
  const suggested = restockQuantity(ingredient, state.batches);
  const outstanding = order ? outstandingQuantity(order) : 0;
  const [quantity, setQuantity] = useState(String(order ? outstanding : suggested));
  const submitted = useRef(false);
  const today = localDate();
  const [receivedOn, setReceivedOn] = useState(today);
  const [expiry, setExpiry] = useState(() => addDays(today, ingredient.leadDays + 5));
  const capacity = state.assumptions.capacities[zone];
  const used = storageUsed(zone, state.ingredients, state.batches);
  const reserved = incomingSpace(zone, state.ingredients, state.orders);
  const units = Number(quantity);
  const space = (order ? used : used + reserved) + units * ingredient.area;
  const fits = space <= capacity + 1e-8;
  const step = ingredient.unit === "each" ? 1 : 0.01;
  const draft = { id: "", ingredientId: ingredient.id, quantity: units, receivedQuantity: units, receivedOn, expiry, orderId: order?.id };
  const minimum = order ? step : Math.ceil(ingredient.minimumOrder / step) * step;
  const valid = quantity !== "" && Number.isFinite(units) && fits && (order
    ? validReceipt(draft, today, outstanding, step)
    : units >= minimum && Math.abs(units / step - Math.round(units / step)) < 1e-7);
  return <Modal title={order ? t("Receive {1}", ingredient.name) : t("Replenish {1}", ingredient.name)} description={t("{1} · {2}-day lead time", supplierDisplayName(ingredient.supplier, t), ingredient.leadDays)} onClose={onClose}>
    <form className="form-stack" onSubmit={event => {
      event.preventDefault();
      if (!valid || submitted.current) return;
      submitted.current = true;
      const id = crypto.randomUUID();
      if (order) {
        update(previous => {
          const occupied = storageUsed(zone, previous.ingredients, previous.batches);
          if (occupied + units * ingredient.area > previous.assumptions.capacities[zone] + 1e-8) return previous;
          const next = receivePurchase(previous.orders, previous.batches, order.id, { ...draft, id: `RC-${id}` });
          return next ? { ...previous, ...next } : previous;
        });
        notify(units < outstanding ? "Partial receipt saved. The order still has an outstanding balance." : "Order received and stock updated.");
      } else {
        update(previous => {
          const occupied = storageUsed(zone, previous.ingredients, previous.batches);
          const incoming = incomingSpace(zone, previous.ingredients, previous.orders);
          if (occupied + incoming + units * ingredient.area > previous.assumptions.capacities[zone] + 1e-8 ||
            previous.orders.some(row => row.ingredientId === ingredient.id && outstandingQuantity(row) > 0)) return previous;
          return { ...previous, orders: [{ id: `PO-${id}`, ingredientId: ingredient.id, quantity: units, status: "Approved" }, ...previous.orders] };
        });
        notify("Replenishment approved in the demo.");
      }
      onSaved?.();
      onClose();
    }}>
      <Field label={t(order ? "Receipt quantity ({1})" : "Order quantity ({1})", t(ingredient.unit))}
        hint={order ? t("Outstanding: {1} {2}", number(outstanding, 2), t(ingredient.unit)) : t("Supplier minimum: {1} {2}", ingredient.minimumOrder, t(ingredient.unit))}>
        <input type="number" min={minimum} max={order ? outstanding : undefined} step={step} value={quantity} onChange={event => setQuantity(event.target.value)} required />
      </Field>
      {order && <div className="field-grid">
        <Field label={t("Received on")}><input type="date" max={today} value={receivedOn} onChange={event => {
          setReceivedOn(event.target.value);
          if (event.target.value > expiry) setExpiry(event.target.value);
        }} required /></Field>
        <Field label={t("Batch use-by date")}><input type="date" min={receivedOn} value={expiry} onChange={event => setExpiry(event.target.value)} required /></Field>
      </div>}
      <p className={fits ? "notice" : "notice warning"}>{t(zone)} {t("storage after this action:")} <strong>{number(space, 2)} / {number(capacity, 2)} {t("m²")}</strong>. {fits ? t("Estimated supplier cost: {1}.", money(units * ingredient.cost)) : t("This quantity exceeds the zone capacity.")}</p>
      <div className="dialog-actions"><button type="button" className="button" onClick={onClose}>{t("Cancel")}</button><button type="submit" className="button primary" disabled={!valid}>{order ? t("Receive batch") : t("Approve replenishment")}</button></div>
    </form>
  </Modal>;
}
