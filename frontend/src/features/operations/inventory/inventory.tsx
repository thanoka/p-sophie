"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Download, LogOut, Plus, RefreshCw, Search, Table2, Warehouse } from "lucide-react";
import { Badge, Empty, Field, Modal, PageHeading, Panel, Select, TableScroll, useRevealRow } from "@/components/ui";
import { SupabaseAccountGate } from "@/components/supabase-account-gate";
import { daysBetween, downloadCsv, isDate, number, zones, type Zone } from "@/lib/demo";
import { canManageStock, loadStockSnapshot, type StockItem, type StockSnapshot } from "./data";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";
import { DailyStock } from "./daily-stock";
import { AddStockSkuDialog } from "./daily-stock-dialogs";
import { StorageRoom } from "./storage-room";

type View = "rack" | "table" | "daily";
type StockRequest = { date: string | null };
type StockResult = { request: StockRequest; snapshot: StockSnapshot | null; failed?: boolean };
const stockDayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" });

export function Inventory() {
  return <SupabaseAccountGate title="Storage room" description="Stock snapshots from Supabase."
    prompt="Sign in to view stock" message="Use your Supabase account to view the storage room.">
    <InventorySnapshot />
  </SupabaseAccountGate>;
}

function InventorySnapshot() {
  const { formatDate, t } = useLanguage();
  const today = stockDayFormat.format(new Date());
  const [view, setView] = useState<View>("rack");
  const [rackZone, setRackZone] = useState<Zone>("Dry");
  const [zone, setZone] = useState("all");
  const [query, setQuery] = useState("");
  const [request, setRequest] = useState<StockRequest>({ date: null });
  const [response, setResponse] = useState<StockResult>();
  const [selected, setSelected] = useState<StockItem | null>(null);
  const [signOutState, setSignOutState] = useState<"idle" | "pending" | "error">("idle");
  const [stockNotice, setStockNotice] = useState("");
  const [managementRequest, setManagementRequest] = useState<StockRequest>();
  const [addingSku, setAddingSku] = useState(false);

  const result = response?.request === request ? response : undefined;
  const snapshot = result?.snapshot;
  const stockDate = snapshot?.date ?? request.date ?? today;
  const canManage = managementRequest === request;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const current = await loadStockSnapshot(getSupabaseClient(), request.date ?? today, request.date === null, controller.signal);
        if (!controller.signal.aborted) setResponse({ request, snapshot: current });
      } catch {
        if (!controller.signal.aborted) setResponse({ request, snapshot: null, failed: true });
      }
    }
    void load();
    return () => controller.abort();
  }, [request, today]);

  useEffect(() => {
    const controller = new AbortController();
    async function checkAccess() {
      try {
        const allowed = await canManageStock(getSupabaseClient(), controller.signal);
        if (!controller.signal.aborted) setManagementRequest(allowed ? request : undefined);
      } catch {
        if (!controller.signal.aborted) setManagementRequest(undefined);
      }
    }
    void checkAccess();
    return () => controller.abort();
  }, [request]);

  useRevealRow("stock-", () => { setView("table"); setZone("all"); setQuery(""); }, Boolean(snapshot));
  useRevealRow("daily-stock", () => setView("daily"), Boolean(result));

  function reload(date = request.date) {
    setStockNotice("");
    setSelected(null);
    setRequest({ date });
  }

  function stockChanged(message: string) {
    reload(stockDate);
    setStockNotice(message);
  }

  async function signOut() {
    if (signOutState === "pending") return;
    setSignOutState("pending");
    try {
      const { error } = await getSupabaseClient().auth.signOut({ scope: "local" });
      if (error) setSignOutState("error");
    } catch {
      setSignOutState("error");
    }
  }

  const search = query.trim().toLowerCase();
  const filtered = snapshot?.items.filter(item => (zone === "all" || item.zone === zone)
    && (item.name.toLowerCase().includes(search) || item.id.toLowerCase().includes(search))) ?? [];

  function exportStock() {
    downloadCsv("stocksophie-inventory-" + stockDate + ".csv", [
      ["Date", "SKU", "Ingredient", "Storage", "Closing stock", "Unit", "FIFO batch", "FIFO expiry", "Supplier"],
      ...filtered.map(item => [stockDate, item.id, item.name, item.zone ?? item.storageType, item.closing, item.unit, item.fifoBatchId ?? "", item.fifoExpiry ?? "", item.supplier ?? ""]),
    ]);
  }

  return <>
    <PageHeading title="Storage room" description={snapshot ? t("Supabase stock snapshot · {1}", formatDate(snapshot.date, true)) : "Stock snapshots from Supabase."} actions={
      <div className="segmented inventory-view-toggle" role="group" aria-label={t("Storage view")}>
        <button type="button" aria-pressed={view === "rack"} onClick={() => setView("rack")}><Warehouse size={16} aria-hidden="true" />{t("Rack")}</button>
        <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}><Table2 size={16} aria-hidden="true" />{t("Table")}</button>
        <button type="button" aria-pressed={view === "daily"} onClick={() => setView("daily")}><CalendarDays size={16} aria-hidden="true" />{t("Daily stock")}</button>
      </div>
    } />
    <div className="filter-bar inventory-snapshot-controls">
      <Field label="Stock date"><input type="date" value={stockDate} max={today} onChange={event => {
        const next = event.target.value;
        if (!isDate(next) || next > today || next === stockDate) return;
        reload(next);
      }} /></Field>
      {view === "rack" && canManage && result && !result.failed &&
        <button type="button" className="button primary compact" onClick={() => setAddingSku(true)}>
          <Plus size={16} aria-hidden="true" />{t("Add SKU to stock")}
        </button>}
      <button type="button" className="button compact" onClick={() => reload()} disabled={!result}><RefreshCw size={16} aria-hidden="true" />{t("Refresh")}</button>
      <button type="button" className="button compact" onClick={() => void signOut()} disabled={signOutState === "pending"}><LogOut size={16} aria-hidden="true" />{t("Sign out")}</button>
    </div>
    {signOutState === "error" && <p className="notice warning" role="alert">{t("Could not sign out. Try again.")}</p>}
    {stockNotice && <p className="notice" role="status">{t(stockNotice)}</p>}
    {!result ? <p className="notice" role="status">{t("Loading stock from Supabase…")}</p>
      : result.failed ? <p className="notice warning" role="alert">{t("Could not load stock. Check read access to SKU and SKU_Master, then refresh.")}</p>
      : view === "daily" ? <DailyStock key={stockDate} date={stockDate} items={snapshot?.items ?? []}
        canManage={canManage} onChanged={stockChanged} />
      : !snapshot ? <p className="notice" role="status">{t("No stock rows are visible for this date. Choose another date or check your Supabase permissions.")}</p>
      : view === "rack" ? <StorageRoom snapshot={snapshot} zone={rackZone} onZone={setRackZone} onOpenItem={setSelected} />
      : <div id="inventory-activity" className="inventory-table-view">
        <Panel title="Stock on hand" actions={<button type="button" className="button compact" onClick={exportStock}>
          <Download size={16} aria-hidden="true" />{t("Download inventory CSV")}
        </button>}>
          <div className="filter-bar panel-filters">
            <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" placeholder={t("Search ingredients or SKU")} aria-label={t("Search ingredients or SKU")} value={query} onChange={event => setQuery(event.target.value)} /></div>
            <Select aria-label={t("Storage zone")} value={zone} onChange={event => setZone(event.target.value)}><option value="all">{t("All zones")}</option>{zones.map(value => <option key={value} value={value}>{t(value)}</option>)}</Select>
          </div>
          {filtered.length ? <TableScroll label={t("Stock on hand table")}><table>
            <thead><tr><th>{t("Ingredient")}</th><th>{t("Storage")}</th><th className="numeric">{t("Closing stock")}</th><th>{t("Oldest batch expiry")}</th><th>{t("Supplier")}</th></tr></thead>
            <tbody>{filtered.map(item => <tr key={item.id} id={"stock-" + item.id}>
              <th scope="row"><span className="stacked-data"><button type="button" className="table-link text-button" onClick={() => setSelected(item)}>{item.name}</button><small>{item.id}</small></span></th>
              <td>{t(item.zone ?? item.storageType ?? "Unassigned")}</td>
              <td className="numeric">{number(item.closing, 6)} {t(item.unit)}</td>
              <td>{item.fifoExpiry ? <Badge tone={daysBetween(snapshot.date, item.fifoExpiry) <= 2 ? "amber" : "neutral"}>{formatDate(item.fifoExpiry, true)}</Badge> : "—"}</td>
              <td>{item.supplier ?? "—"}</td>
            </tr>)}</tbody>
          </table></TableScroll> : <Empty message="No ingredients match these filters." />}
        </Panel>
      </div>}
    {addingSku && <AddStockSkuDialog date={stockDate} items={snapshot?.items ?? []} onClose={() => setAddingSku(false)}
      onSaved={() => { setAddingSku(false); stockChanged("SKU added to stock."); }} />}
    {selected && <Modal title={selected.name} description={selected.id} onClose={() => setSelected(null)}>
      <dl className="stock-item-details">
        <div><dt>{t("Closing stock")}</dt><dd>{number(selected.closing, 6)} {t(selected.unit)}</dd></div>
        <div><dt>{t("Supplier")}</dt><dd>{selected.supplier ?? "—"}</dd></div>
        <div><dt>{t("Oldest batch")}</dt><dd>{selected.fifoBatchId ?? "—"}</dd></div>
        {selected.fifoReceipt && <div><dt>{t("Received on")}</dt><dd>{formatDate(selected.fifoReceipt, true)}</dd></div>}
        {selected.fifoExpiry && <div><dt>{t("Expiry date")}</dt><dd>{formatDate(selected.fifoExpiry, true)}</dd></div>}
      </dl>
      <div className="dialog-actions"><button type="button" className="button" onClick={() => setSelected(null)}>{t("Done")}</button></div>
    </Modal>}
  </>;
}
