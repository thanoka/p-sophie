"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { ChartNoAxesCombined, ClipboardList, FileText, RefreshCw, ShoppingCart, Truck } from "lucide-react";
import { Empty, Field, Metric, Modal, PageHeading, Panel, Select, TableScroll } from "@/components/ui";
import { useLanguage } from "@/lib/language";
import { WasteReportView, type WasteReportRecord } from "@/features/waste-report";
import purchasingStyles from "./purchasing/purchasing.module.css";
import { PurchaseRecordsDialog } from "./purchasing/purchase-records-dialog";
import { ReplenishmentPlanner } from "./purchasing/replenishment-planner";
import { AddStockSkuButton } from "./inventory/daily-stock-dialogs";
import { canManageStock } from "./inventory/data";
import { bangkokDate } from "./purchasing/replenishment";
import { inventoryReadError } from "./inventory/storage-zone";
import { writeVerifiedOperation } from "./verified-operation";
import { SupplierManagement } from "./supplier-management";
import { useOperationsCapabilities } from "./use-operations-capabilities";
import { supplierNameKey } from "./supplier-directory-model";
import { LiveStockDashboard } from "./live-stock-dashboard";
import {
  readProduction, type IngredientOption, type LiveSection, type LotRow,
  type OperationAction, type OrderRow, type SupplierRow,
} from "./production";

type Data = NonNullable<Awaited<ReturnType<typeof readProduction>>>;
type Dialog =
  | { action: "opening_lot" | "create_order" | "assign_supplier" }
  | { action: "record_waste"; lot?: LotRow }
  | { action: "receive_order" | "cancel_order"; order: OrderRow }
  | { action: "save_supplier"; supplier?: SupplierRow; toggle?: boolean };

export const liveSections = {
  inventory: "Storage room", waste: "Waste report", purchasing: "Purchase orders", suppliers: "Suppliers",
} as const;

const actionLabels: Record<OperationAction, string> = {
  opening_lot: "Record opening stock", create_order: "Create purchase order", receive_order: "Receive batch",
  cancel_order: "Cancel remaining order", record_waste: "Log waste", save_supplier: "Save supplier", assign_supplier: "Assign ingredient",
};

export const liveDescriptions: Record<LiveSection, string> = {
  inventory: "Manage dry, chilled, and frozen stock.",
  waste: "Track discarded stock and see where losses come from.",
  purchasing: "Plan purchases, review orders, and manage your supplier network.",
  suppliers: "Plan purchases, review orders, and manage your supplier network.",
};

export function ProductionOperations({ client, section, sessionActions }: {
  client: SupabaseClient; section: LiveSection; sessionActions: ReactNode;
}) {
  const { t, formatDate, locale } = useLanguage();
  const [data, setData] = useState<Data | null | undefined>();
  const [error, setError] = useState<"setup" | "load" | "permission" | null>(null);
  const [loading, setLoading] = useState(true);
  const [generation, setGeneration] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [records,setRecords]=useState<"documents"|"receipts"|null>(null);
  const [notice, setNotice] = useState(false);
  const [canAddSku, setCanAddSku] = useState(false);
  const formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const currency = new Intl.NumberFormat(locale, { style: "currency", currency: "USD" });
  const qty = (value: number) => formatter.format(value);
  const date = (value: string | null) => value ? formatDate(value, true) : "—";

  useEffect(() => {
    const request = new AbortController();
    readProduction(client, section, request.signal).then(
      value => { if (!request.signal.aborted) { setData(value); setLoading(false); } },
      (cause: { code?: string }) => {
        if (!request.signal.aborted) {
          setLoading(false);
          setError(inventoryReadError(cause));
        }
      },
    );
    return () => request.abort();
  }, [client, section, generation]);

  useEffect(() => {
    if (section !== "inventory") return;
    const controller = new AbortController();
    const { signal } = controller;
    void canManageStock(client, signal).then(
      allowed => { if (!signal.aborted) setCanAddSku(allowed); },
      () => { if (!signal.aborted) setCanAddSku(false); },
    );
    return () => controller.abort();
  }, [client, section, generation]);

  function refresh() {
    setCanAddSku(false);
    setLoading(true);
    setData(undefined);
    setError(null);
    setGeneration(previous => previous + 1);
  }

  const ingredientById = new Map(data?.ingredients.map(item => [item.sku_id, item]));
  const ingredientName = (id: string) => ingredientById.get(id)?.sku_name ?? id;
  const unit = (id: string) => ingredientById.get(id)?.unit ?? "";

  const supplierById = new Map(data?.suppliers.map(item => [item.id, item]));
  const capabilities = useOperationsCapabilities(generation);
  const operator = data?.role === "operator" && capabilities.canWrite && !loading && !error;
  const suppliers = data?.suppliers.filter(supplier => supplier.active) ?? [];

  function action(label: string, task: Dialog, disabled = false) {
    return <button type="button" className="button compact" disabled={disabled} onClick={() => { setNotice(false); setDialog(task); }}>{t(label)}</button>;
  }

  let primary: ReactNode;
  if (operator && data) {
    switch (section) {
      case "inventory": primary = action("Record opening stock", { action: "opening_lot" }, !data.ingredients.length); break;
      case "purchasing": primary = action("Create purchase order", { action: "create_order" }, !data.supplierItems.some(item => item.active && supplierById.get(item.supplier_id)?.active)); break;
      case "suppliers": primary = <>{action("Add supplier", { action: "save_supplier" })}
        {action("Assign ingredient", { action: "assign_supplier" }, !suppliers.length || !data.ingredients.length)}</>; break;
    }
  }

  if(section==="suppliers") primary=<>
    <span title={t(capabilities.reason)}><button className="button compact" type="button" disabled={!operator} onClick={()=>setDialog({action:"save_supplier"})}>{t("Add supplier")}</button></span>
    <span title={t(capabilities.reason)}><button className="button compact" type="button" disabled={!operator || !suppliers.length || !data?.ingredients.length} onClick={()=>setDialog({action:"assign_supplier"})}>{t("Assign ingredient")}</button></span>
  </>;

  const controls = <>{sessionActions}<button className="icon-button outline" type="button" title={t("Refresh records")} aria-label={t("Refresh records")} onClick={refresh} disabled={loading}><RefreshCw size={17} aria-hidden="true"/></button></>;
  const status = <>
    {!capabilities.canWrite && <p className="notice" role="status">{t(capabilities.reason)}</p>}
    {notice && <p className="empty" role="status">{t("Saved to Supabase.")}</p>}
    {error && <p className="empty" role="alert">{t(error === "permission" ? "Permission denied reading Operations records." : error === "setup"
      ? "The live Operations database has not been installed. Ask the project owner to apply the migration."
      : "Supabase records could not be loaded.")}</p>}
    {loading && <p className="empty" role="status">{t("Loading Supabase records…")}</p>}
    {data === null && <Empty message="This account does not yet have Operations access." />}
  </>;

  function renderEditor(reset?: () => void) {
    if (!dialog || !data || !operator) return null;
    return <OperationEditor client={client} data={data} dialog={dialog} onClose={() => setDialog(null)}
      onSaved={() => { setDialog(null); setNotice(true); reset?.(); refresh(); }} />;
  }

  const heading = section === "purchasing" || section === "suppliers" ? "Orders & Suppliers" : liveSections[section];
  if(data?.role === "pos" && section !== "inventory") return <><PageHeading title={heading} description={liveDescriptions[section]} actions={controls}/><Empty message="This account does not yet have Operations access."/></>;
  if (!data) return <>
    <PageHeading title={heading} description={liveDescriptions[section]} actions={controls} />
    <Panel title={liveSections[section]}>{status}</Panel>
  </>;

  if (section === "inventory") return <>
    <LiveStockDashboard lots={data.lots} ingredients={data.ingredients} storageTypes={data.storageTypes}
      rackActions={canAddSku && data.role === "operator" && !loading && !error &&
        <AddStockSkuButton date={bangkokDate()} onSaved={() => { setNotice(true); refresh(); }} />}
      controls={<>{primary}{operator && <Link className="button" href="/operations/#purchasing">{t("Receive stock")}</Link>}{controls}</>}
      status={<>{status}{!data.lots.length && <p className="notice">{t("No live lots yet. Enter confirmed opening stock or receive a purchase order.")}</p>}</>}
      onLogWaste={operator ? lot => { setNotice(false); setDialog({ action: "record_waste", lot }); } : undefined} />
    {renderEditor()}
  </>;

  if (section === "waste") {
    const lots = new Map(data.lots.map(lot => [lot.id, lot]));
    const records: WasteReportRecord[] = data.waste.map(row => {
      const lot = lots.get(row.lot_id);
      const sku = lot?.sku_id ?? "";
      return {
        id: row.id, date: row.recorded_on, ingredientId: sku, batchId: row.lot_id,
        batchReference: lot?.lot_code, receivedOn: lot?.received_on, expiry: lot?.expires_on,
        ingredient: { id: sku, name: ingredientName(sku) || "—", unit: unit(sku) },
        reason: row.reason, quantity: row.quantity, cost: row.unit_cost === null ? null : row.quantity * row.unit_cost,
      };
    });
    return <WasteReportView records={records} actions={controls} status={status} renderLog={renderEditor}
      log={operator ? { open: () => { setNotice(false); setDialog({ action: "record_waste" }); },
        enabled: data.lots.some(lot => lot.available > 0), emptyHint: "Receive stock or enter an opening lot before logging waste." } : undefined} />;
  }

  return <div className={purchasingStyles.page}>
    <PageHeading title={heading} description={liveDescriptions[section]} actions={<>
      <Link className="button" href="/forecast/"><ChartNoAxesCombined size={16} aria-hidden="true" />{t("Demand forecast")}</Link>
      <button className="button" type="button" onClick={()=>setRecords("documents")}><FileText size={16} aria-hidden="true"/>{t("View documents")}</button>
      <button className="button" type="button" onClick={()=>setRecords("receipts")}><ClipboardList size={16} aria-hidden="true"/>{t("Received items")}</button>
      {controls}
    </>} />
    <div className="metrics three">
      <Metric label="Open purchase orders" value={qty(data.orders.filter(order => !order.cancelled_at && order.received < order.ordered).length)} icon={ShoppingCart} />
      <Metric label="Active suppliers" value={qty(suppliers.length)} icon={Truck} />
      <Metric label="Received purchase orders" value={qty(data.orders.filter(order => order.received === order.ordered).length)} icon={ClipboardList} />
    </div>
    <div className={purchasingStyles.navigation}>
      <nav className={`segmented ${purchasingStyles.sections}`} aria-label={t("Orders and suppliers sections")}>
        <a href="#purchasing" aria-current={section === "purchasing" ? "true" : undefined}>{t("Purchase orders")}</a>
        <a href="#suppliers" aria-current={section === "suppliers" ? "true" : undefined}>{t("Suppliers")}</a>
      </nav>
      <span className={purchasingStyles.source}>{t("Operations in Supabase")}</span>
    </div>
    <Panel title={liveSections[section]} actions={primary}>
    {status}
    {data && section === "purchasing" && (data.orders.length ? <RecordsTable label="Purchase orders"
      headers={["Order", "Ingredient", "Supplier", "Ordered quantity", "Received quantity", "Outstanding quantity", "Estimated cost", "Expected on", "Status", "Actions"]}>
      {[...data.orders].sort((a, b) => b.created_on.localeCompare(a.created_on)).map(order => {
        const status = order.cancelled_at ? "Cancelled" : order.received === order.ordered ? "Received" : order.received > 0 ? "Partially received" : "Open";
        return <tr key={order.id}><td title={order.id}>{order.id.slice(0, 8).toUpperCase()}</td><td>{ingredientName(order.sku_id)} · {unit(order.sku_id)}</td>
          <td>{supplierById.get(order.supplier_id)?.name ?? "—"}</td><td className="numeric">{qty(order.ordered)}</td>
          <td className="numeric">{qty(order.received)}</td><td className="numeric">{qty(order.cancelled_at ? 0 : order.ordered - order.received)}</td>
          <td className="numeric">{order.unit_cost === null ? "—" : currency.format(order.ordered * order.unit_cost)}</td>
          <td>{date(order.expected_on)}</td><td>{t(status)}</td>
          <td>{operator && !order.cancelled_at && order.received < order.ordered && <div className="row-buttons">
            {action("Receive batch", { action: "receive_order", order })}
            {action("Cancel remaining order", { action: "cancel_order", order })}
          </div>}</td></tr>;
      })}
    </RecordsTable> : <Empty message="No live purchase orders yet. Assign ingredients to an active supplier to start." />)}
    {section === "suppliers" && <SupplierManagement client={client} data={data} capabilities={capabilities}
      onManage={supplier=>setDialog({action:"save_supplier",supplier})}
      onToggle={supplier=>setDialog({action:"save_supplier",supplier,toggle:true})}/>}
    </Panel>
    {section==="purchasing" && <details id="supabase-purchase-planner"><summary>{t("Closing stock and manager-reviewed purchase plan")}</summary><ReplenishmentPlanner/></details>}
    {records && <PurchaseRecordsDialog mode={records} client={client} data={data} onClose={()=>setRecords(null)}/>}
    {renderEditor()}
  </div>;
}

function RecordsTable({ label, headers, children }: { label: string; headers: string[]; children: ReactNode }) {
  const { t } = useLanguage();
  return <TableScroll label={t(label)}><table>
    <thead><tr>{headers.map(header => <th key={header} scope="col">{t(header)}</th>)}</tr></thead>
    <tbody>{children}</tbody>
  </table></TableScroll>;
}

export function OperationEditor({ dialog, client, data, onClose, onSaved }: {
  dialog: Dialog; client: SupabaseClient; data: Data; onClose: () => void; onSaved: () => void;
}) {
  const { t } = useLanguage();
  const [supplierId, setSupplierId] = useState("");
  const [lotId, setLotId] = useState(dialog.action === "record_waste" ? dialog.lot?.id ?? "" : "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const retry = useRef<{ requestId: string; fingerprint: string } | null>(null);
  const action = dialog.action;
  const order = "order" in dialog ? dialog.order : undefined;
  const supplier = "supplier" in dialog ? dialog.supplier : undefined;
  const [supplierActive,setSupplierActive] = useState(dialog.action === "save_supplier" && dialog.toggle ? !supplier?.active : supplier?.active ?? true);
  const lot = data.lots.find(row => row.id === lotId);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const activeSuppliers = data.suppliers.filter(row => row.active && (action !== "create_order" || data.supplierItems.some(item => item.active && item.supplier_id === row.id)));
  const choices = action === "create_order"
    ? data.ingredients.filter(sku => data.supplierItems.some(item => item.active && item.supplier_id === supplierId && item.sku_id === sku.sku_id))
    : data.ingredients;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    const details: Record<string, string | boolean> = {};
    for (const [key, value] of new FormData(event.currentTarget)) if (typeof value === "string") details[key] = value;
    if (action === "save_supplier") {
      details.active = details.active === "on";
      if (supplier) details.supplier_id = supplier.id;
    }
    if (action === "assign_supplier") details.active = details.active === "on";
    if (order) details.order_id = order.id;
    if(action === "save_supplier" && data.suppliers.some(row=>row.id!==supplier?.id && supplierNameKey(row.name)===supplierNameKey(String(details.name??"")))) {
      setError("A supplier with this name already exists. Manage the existing supplier instead.");inFlight.current=false;return;
    }
    const fingerprint = JSON.stringify(details);
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, requestId: crypto.randomUUID() };

    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      await writeVerifiedOperation(client, retry.current.requestId, action, details);
      onSaved();
    } catch (cause) {
      const message = (cause as { message?: string }).message;
      setError(message ?? "The operation could not be saved.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  const canSave = action !== "create_order" || !!supplierId;
  return <Modal title={t(actionLabels[action])} onClose={() => { if (!pending) onClose(); }}>
    <form className="form-stack" onSubmit={submit}>
      {action === "cancel_order" && <p>{t("Cancel only the unreceived balance. Existing lots stay in stock.")}</p>}
      {action === "opening_lot" && <p>{t("Enter the quantity physically counted for this lot.")}</p>}
      {(action === "assign_supplier" || action === "create_order") && <Field label="Supplier">
        <Select name="supplier_id" required value={supplierId} onChange={event => setSupplierId(event.target.value)} disabled={pending}>
          <option value="">{t("Choose a supplier")}</option>
          {activeSuppliers.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </Select>
      </Field>}
      {(action === "opening_lot" || action === "create_order" || action === "assign_supplier") &&
        <IngredientField key={supplierId} ingredients={choices} disabled={pending} />}
      {action === "record_waste" && <>
        <Field label="Ingredient batch"><Select name="lot_id" required value={lotId} onChange={event => setLotId(event.target.value)} disabled={pending}>
          <option value="">{t("Choose a lot")}</option>
          {data.lots.filter(row => row.available > 0).map(row => <option key={row.id} value={row.id}>{lotLabel(row, data.ingredients)}</option>)}
        </Select></Field>
        <Field label="Waste date"><input name="recorded_on" type="date" required min={lot?.received_on} max={today} defaultValue={today} disabled={pending} /></Field>
        <Field label="Reason"><input name="reason" required maxLength={240} disabled={pending} /></Field>
      </>}
      {["opening_lot", "create_order", "receive_order", "record_waste"].includes(action) && <Field label="Quantity in base units">
        <input name="quantity" type="number" min="0.001" step="0.001" max={order ? (order.ordered - order.received).toFixed(3) : lot?.available}
          required disabled={pending} />
      </Field>}
      {(action === "opening_lot" || action === "create_order") && <Field label="Unit cost (USD)" hint="Leave blank to use the catalog cost.">
        <input name="unit_cost" type="number" min="0" step="0.000001" disabled={pending} />
      </Field>}
      {action === "assign_supplier" && <label><input type="checkbox" name="active" defaultChecked disabled={pending} /> {t("Active supplier assignment")}</label>}
      {(action === "opening_lot" || action === "receive_order") && <>
        <Field label="Lot reference"><input name="lot_code" required maxLength={100} disabled={pending} /></Field>
        <div className="field-grid">
          <Field label="Received on"><input name="received_on" type="date" required min={order?.created_on} max={today} defaultValue={today} disabled={pending} /></Field>
          <Field label="Batch use-by date"><input name="expires_on" type="date" required disabled={pending} /></Field>
        </div>
      </>}
      {action === "create_order" && <Field label="Expected on"><input name="expected_on" type="date" min={today} disabled={pending} /></Field>}
      {action === "save_supplier" && <>
        <Field label="Supplier name"><input name="name" autoComplete="organization" required maxLength={120} defaultValue={supplier?.name} disabled={pending} /></Field>
        <Field label="Contact"><input name="contact" maxLength={240} defaultValue={supplier?.contact} disabled={pending} /></Field>
        <label><input name="active" type="checkbox" checked={supplierActive} onChange={event=>setSupplierActive(event.target.checked)} disabled={pending} /> {t("Active supplier")}</label>
      </>}
      {action==="save_supplier" && supplier?.active && !supplierActive && <label className="notice warning"><input type="checkbox" required disabled={pending}/>{t("Confirm deactivation. Existing orders and receipts will be retained.")}</label>}
      {error && <p className="notice warning" role="alert">{t(error)}</p>}
      <div className="dialog-actions">
        <button className="button" type="button" onClick={onClose} disabled={pending}>{t("Close")}</button>
        <button className="button primary" type="submit" disabled={pending || !canSave}>{t(pending ? "Saving…" : actionLabels[action])}</button>
      </div>
    </form>
  </Modal>;
}

function IngredientField({ ingredients, disabled }: { ingredients: IngredientOption[]; disabled: boolean }) {
  const { t } = useLanguage();
  return <Field label="Ingredient"><Select name="sku_id" required defaultValue="" disabled={disabled}>
    <option value="">{t("Choose an ingredient")}</option>
    {ingredients.map(item => <option key={item.sku_id} value={item.sku_id}>{item.sku_name ?? item.sku_id} · {item.unit ?? "—"}</option>)}
  </Select></Field>;
}

function lotLabel(lot: LotRow, ingredients: IngredientOption[]) {
  const ingredient = ingredients.find(row => row.sku_id === lot.sku_id);
  return [ingredient?.sku_name ?? lot.sku_id, lot.lot_code, `${lot.available} ${ingredient?.unit ?? ""}`.trim()].join(" · ");
}
