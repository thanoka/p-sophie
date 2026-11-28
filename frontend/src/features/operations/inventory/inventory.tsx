"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { CalendarDays, Download, RefreshCw, Search, Table2, Warehouse } from "lucide-react";
import { Badge, Empty, Modal, PageHeading, Panel, Select, TableScroll, useRevealRow } from "@/components/ui";
import { SupabaseAccountGate } from "@/components/supabase-account-gate";
import { CalendarDatePicker, displayCalendarDay } from "@/components/calendar-date-picker";
import { bangkokDate } from "../purchasing/replenishment";
import { inventoryReadError } from "./storage-zone";
import { LiveOperations } from "../live-operations";
import { daysBetween, downloadCsv, number, zones, type Zone } from "@/lib/demo";
import { canManageStock, loadStockSnapshot, type StockItem, type StockSnapshot } from "./data";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";
import { OperationsDatabaseLink } from "../database-link";
import { DailyStock } from "./daily-stock";
import { AddStockSkuButton } from "./daily-stock-dialogs";
import { StorageRoom } from "./storage-room";

type View = "rack" | "table" | "daily";
type StockRequest = { date: string | null };
type ManagementAccess = "allowed" | "read-only" | "setup" | "unavailable";
type SnapshotProps = {
  date: string | null;
  openDaily: boolean;
  onDateResolved: (date: string) => void;
};
type StockResult = { request: StockRequest; snapshot: StockSnapshot | null; failed?: boolean; permissionDenied?: boolean };

function subscribeToHashChange(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

export function Inventory() {
  const { language } = useLanguage();
  const [snapshotQuery, setSnapshotQuery] = useState<string | null>(null);
  const [resolvedDate, setResolvedDate] = useState<string | null>(null);
  const openDaily = useSyncExternalStore(
    subscribeToHashChange,
    () => window.location.hash === "#daily-stock",
    () => false,
  );
  const showLive = snapshotQuery === null && !openDaily;
  const today = bangkokDate();

  return <>
    <div className="filter-bar" style={{ alignItems: "flex-end" }}>
      <CalendarDatePicker label="Stock date" value={showLive ? today : resolvedDate ?? snapshotQuery ?? today}
        max={today} onChange={date => {
          setSnapshotQuery(date);
          setResolvedDate(date);
        }} />
      {!showLive && <button type="button" className="button" onClick={() => {
        setSnapshotQuery(null);
        setResolvedDate(null);
        if (openDaily) window.location.hash = "";
      }}>
        {language === "th" ? "กลับไปสต็อกปัจจุบัน" : "Back to current stock"}
      </button>}
    </div>
    {showLive ? <LiveOperations initialSection="inventory" showSignOut={false} />
      : <HistoricalInventory date={snapshotQuery} openDaily={openDaily} onDateResolved={setResolvedDate} />}
  </>;
}

function HistoricalInventory(props: SnapshotProps) {
  return <SupabaseAccountGate title="Storage room" description="Stock snapshots from Supabase."
    prompt="Sign in to view stock" message="Use your Supabase account to view the storage room.">
    <InventorySnapshot {...props} />
  </SupabaseAccountGate>;
}

function InventorySnapshot({ date, openDaily, onDateResolved }: SnapshotProps) {
  const { formatDate, t } = useLanguage();
  const today = bangkokDate();
  const [view, setView] = useState<View>(openDaily ? "daily" : "rack");
  const [rackZone, setRackZone] = useState<Zone>("Dry");
  const [zone, setZone] = useState("all");
  const [query, setQuery] = useState("");
  const [request, setRequest] = useState<StockRequest>({ date });
  const [response, setResponse] = useState<StockResult>();
  const [selected, setSelected] = useState<StockItem | null>(null);
  const [stockNotice, setStockNotice] = useState("");
  const [management, setManagement] = useState<{ request: StockRequest; access: ManagementAccess }>();

  useEffect(() => {
    setSelected(null);
    setStockNotice("");
    setRequest({ date });
  }, [date]);

  useEffect(() => {
    if (openDaily) setView("daily");
  }, [openDaily]);
  const result = response?.request === request ? response : undefined;
  const snapshot = result?.snapshot;
  const stockDate = snapshot?.date ?? request.date ?? today;
  const access = management?.request === request ? management.access : undefined;
  const canManage = access === "allowed";

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const current = await loadStockSnapshot(getSupabaseClient(), request.date ?? today, request.date === null, controller.signal);
        if (!controller.signal.aborted) {setResponse({ request, snapshot: current });if(current)onDateResolved(current.date);}
      } catch (cause) {
        if (!controller.signal.aborted) setResponse({ request, snapshot: null, failed: true, permissionDenied:inventoryReadError(cause)==="permission" });
      }
    }
    void load();
    return () => controller.abort();
  }, [request, today, onDateResolved]);

  useEffect(() => {
    const controller = new AbortController();
    async function checkAccess() {
      try {
        const allowed = await canManageStock(getSupabaseClient(), controller.signal);
        if (!controller.signal.aborted) setManagement({ request, access: allowed ? "allowed" : "read-only" });
      } catch (cause) {
        if (!controller.signal.aborted) setManagement({
          request, access: inventoryReadError(cause) === "setup" ? "setup" : "unavailable",
        });
      }
    }
    void checkAccess();
    return () => controller.abort();
  }, [request]);

  useRevealRow("stock-", () => { setView("table"); setZone("all"); setQuery(""); }, Boolean(snapshot));

  function reload(date = request.date) {
    setStockNotice("");
    setSelected(null);
    setRequest({ date });
  }

  function stockChanged(message: string) {
    reload(stockDate);
    setStockNotice(message);
  }

  const search = query.trim().toLowerCase();
  const filtered = snapshot?.items.filter(item => (zone === "all" || (zone==="unassigned" ? !item.zone : item.zone === zone))
    && (item.name.toLowerCase().includes(search) || item.id.toLowerCase().includes(search))) ?? [];

  function exportStock() {
    downloadCsv("stocksophie-inventory-" + stockDate + ".csv", [
      ["Date", "SKU", "Ingredient", "Storage", "Closing stock", "Unit", "FIFO batch", "FIFO expiry", "Supplier"],
      ...filtered.map(item => [stockDate, item.id, item.name, item.zone ?? item.storageType, item.closing, item.unit, item.fifoBatchId ?? "", item.fifoExpiry ?? "", item.supplier ?? ""]),
    ]);
  }

  return <>
    <PageHeading title="Storage room" description={snapshot ? t("Supabase stock snapshot · {1}", displayCalendarDay(snapshot.date)) : "Stock snapshots from Supabase."} actions={
      <div className="segmented inventory-view-toggle" role="group" aria-label={t("Storage view")}>
        <button type="button" aria-pressed={view === "rack"} onClick={() => setView("rack")}><Warehouse size={16} aria-hidden="true" />{t("Rack")}</button>
        <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}><Table2 size={16} aria-hidden="true" />{t("Table")}</button>
        <button type="button" aria-pressed={view === "daily"} onClick={() => setView("daily")}><CalendarDays size={16} aria-hidden="true" />{t("Daily stock")}</button>
      </div>
    } />
    <div className="filter-bar inventory-snapshot-controls">
      <button type="button" className="button compact" onClick={() => reload()} disabled={!result}><RefreshCw size={16} aria-hidden="true" />{t("Refresh")}</button>
      <OperationsDatabaseLink section="inventory" />
    </div>
    {stockNotice && <p className="notice" role="status">{t(stockNotice)}</p>}
    {access === "setup" && <p className="notice warning" role="status">{t("Install the daily stock management migration in Supabase to enable stock counts and SKU changes.")}</p>}
    {access === "unavailable" && <p className="notice warning" role="status">{t("Could not check stock management access. Refresh to try again.")}</p>}
    <p className="notice">{t("SKU snapshot quantities are per ingredient, not individual lot balances. FIFO fields describe only the oldest lot.")}</p>
    {snapshot && snapshot.items.some(item=>!item.zone) && <p className="notice warning">{t("Some storage categories are unknown. These items remain in the table under Unassigned.")}</p>}
    {!result ? <p className="notice" role="status">{t("Loading stock from Supabase…")}</p>
      : result.failed ? <p className="notice warning" role="alert">{t(result.permissionDenied ? "Permission denied reading inventory. Check SKU and SKU_Master access." : "Could not load stock. Check read access to SKU and SKU_Master, then refresh.")}</p>
      : view === "daily" ? <DailyStock key={stockDate} date={stockDate} items={snapshot?.items ?? []}
        canManage={canManage} onChanged={stockChanged} />
      : view === "rack" ? <>
        {!snapshot && <p className="notice" role="status">{t("No stock rows are visible for this date. Choose another date or check your Supabase permissions.")}</p>}
        <StorageRoom snapshot={snapshot ?? { date: stockDate, items: [] }} zone={rackZone}
          onZone={setRackZone} onOpenItem={setSelected} actions={canManage &&
            <AddStockSkuButton key={stockDate} date={stockDate} items={snapshot?.items ?? []}
              onSaved={() => stockChanged("SKU added to stock.")} />} />
      </>
      : !snapshot ? <p className="notice" role="status">{t("No stock rows are visible for this date. Choose another date or check your Supabase permissions.")}</p>
      : <div id="inventory-activity" className="inventory-table-view">
        <Panel title="Stock on hand" actions={<button type="button" className="button compact" onClick={exportStock}>
          <Download size={16} aria-hidden="true" />{t("Download inventory CSV")}
        </button>}>
          <div className="filter-bar panel-filters">
            <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" placeholder={t("Search ingredients or SKU")} aria-label={t("Search ingredients or SKU")} value={query} onChange={event => setQuery(event.target.value)} /></div>
            <Select aria-label={t("Storage zone")} value={zone} onChange={event => setZone(event.target.value)}><option value="all">{t("All zones")}</option><option value="unassigned">{t("Unassigned")}</option>{zones.map(value => <option key={value} value={value}>{t(value)}</option>)}</Select>
          </div>
          {filtered.length ? <TableScroll label={t("Stock on hand table")} className="stock-grid"><table role="table">
            <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">{t("Ingredient")}</th><th scope="col" role="columnheader">{t("Storage")}</th><th scope="col" role="columnheader" className="numeric">{t("Closing stock")}</th><th scope="col" role="columnheader">{t("Oldest batch expiry")}</th><th scope="col" role="columnheader">{t("Supplier")}</th></tr></thead>
            <tbody role="rowgroup">{filtered.map(item => <tr role="row" key={item.id} id={"stock-" + item.id}>
              <th scope="row" role="rowheader"><span className="stacked-data"><button type="button" className="table-link text-button" onClick={() => setSelected(item)}>{item.name}</button><small>{item.id}</small></span></th>
              <td role="cell"><span className="stock-grid-label" aria-hidden="true">{t("Storage")}</span>{t(item.zone ?? item.storageType ?? "Unassigned")}</td>
              <td className="numeric" role="cell"><span className="stock-grid-label" aria-hidden="true">{t("Closing stock")}</span>{number(item.closing, 6)} {t(item.unit)}</td>
              <td role="cell"><span className="stock-grid-label" aria-hidden="true">{t("Oldest batch expiry")}</span>{item.fifoExpiry ? <Badge tone={daysBetween(snapshot.date, item.fifoExpiry) <= 2 ? "amber" : "neutral"}>{formatDate(item.fifoExpiry, true)}</Badge> : "—"}</td>
              <td role="cell"><span className="stock-grid-label" aria-hidden="true">{t("Supplier")}</span>{item.supplier ?? "—"}</td>
            </tr>)}</tbody>
          </table></TableScroll> : <Empty message="No ingredients match these filters." />}
        </Panel>
      </div>}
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
