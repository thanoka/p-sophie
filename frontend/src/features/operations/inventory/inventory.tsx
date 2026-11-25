"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { CalendarDays, Download, RefreshCw, Search, Table2, Warehouse } from "lucide-react";
import { Badge, Empty, Field, Modal, PageHeading, Panel, Select, TableScroll, useRevealRow } from "@/components/ui";
import { SupabaseAccountGate } from "@/components/supabase-account-gate";
import { CalendarDatePicker,displayCalendarDay } from "@/components/calendar-date-picker";
import { bangkokDate } from "../purchasing/replenishment";
import { inventoryReadError } from "./storage-zone";
import { LiveOperations } from "../live-operations";
import { daysBetween, downloadCsv, isDate, localDate, number, zones, type Zone } from "@/lib/demo";
import { loadStockSnapshot, type StockItem, type StockSnapshot } from "./data";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";
import { OperationsDatabaseLink } from "../database-link";
import { DailyStock } from "./daily-stock";
import { StorageRoom } from "./storage-room";

type View = "rack" | "table" | "daily";
type StockRequest = { date: string | null };
type StockResult = { request: StockRequest; snapshot: StockSnapshot | null; failed?: boolean; permissionDenied?: boolean };

function subscribeToHashChange(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

export function Inventory() {
  const [source,setSource] = useState<'current'|'history'>('current');
  const {language}=useLanguage();
  const [snapshotQuery,setSnapshotQuery]=useState<string|null>(null),[resolvedDate,setResolvedDate]=useState<string|null>(null);
  const dailyRequested=useSyncExternalStore(subscribeToHashChange,()=>window.location.hash==="#daily-stock",()=>false);
  return <><div className="filter-bar"><CalendarDatePicker label="Stock date" value={source==='current'&&!dailyRequested?bangkokDate():resolvedDate??snapshotQuery??bangkokDate()} max={bangkokDate()} onChange={date=>{setSnapshotQuery(date);setResolvedDate(date);setSource("history");}}/><label className="field"><span>Supabase</span><Select aria-label="Inventory source" value={dailyRequested?'history':source} onChange={event=>{setSource(event.target.value as typeof source);if(window.location.hash==='#daily-stock')window.location.hash='';}}><option value="current">{language==='th'?'สต็อกปัจจุบัน / รับสินค้า':'Current stock / Receiving'}</option><option value="history">{language==='th'?'ประวัติ Snapshot':'Historical snapshots'}</option></Select></label></div>{source==='current'&&!dailyRequested?<LiveOperations initialSection="inventory" showSignOut={false}/>:<HistoricalInventory date={snapshotQuery} onDateResolved={setResolvedDate}/>}</>;
}
function HistoricalInventory({date,onDateResolved}:{date:string|null;onDateResolved:(date:string)=>void}) {
  return <SupabaseAccountGate title="Storage room" description="Stock snapshots from Supabase."
    prompt="Sign in to view stock" message="Use your Supabase account to view the storage room.">
    <InventorySnapshot date={date} onDateResolved={onDateResolved}/>
  </SupabaseAccountGate>;
}

function InventorySnapshot({date,onDateResolved}:{date:string|null;onDateResolved:(date:string)=>void}) {
  const { formatDate, t } = useLanguage();
  const today = bangkokDate();
  const [view, setView] = useState<View>("rack");
  const [rackZone, setRackZone] = useState<Zone>("Dry");
  const [zone, setZone] = useState("all");
  const [query, setQuery] = useState("");
  const [request, setRequest] = useState<StockRequest>({ date });
  const [response, setResponse] = useState<StockResult>();
  const [selected, setSelected] = useState<StockItem | null>(null);

  useEffect(()=>{setSelected(null);setRequest({date});},[date]);
  const result = response?.request === request ? response : undefined;
  const snapshot = result?.snapshot;
  const stockDate = snapshot?.date ?? request.date ?? today;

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

  useRevealRow("stock-", () => { setView("table"); setZone("all"); setQuery(""); }, Boolean(snapshot));
  useRevealRow("daily-stock", () => setView("daily"), Boolean(snapshot));

  function reload(date = request.date) {
    setSelected(null);
    setRequest({ date });
  }

  const search = query.trim().toLowerCase();
  const filtered = snapshot?.items.filter(item => (zone === "all" || (zone==="unassigned" ? !item.zone : item.zone === zone))
    && (item.name.toLowerCase().includes(search) || item.id.toLowerCase().includes(search))) ?? [];

  function exportStock() {
    downloadCsv("stocksophie-inventory-" + stockDate + ".csv", [
      ["Date", "SKU", "Ingredient", "Storage", "Closing stock", "Unit", "FIFO batch", "FIFO expiry", "Supplier"],
      ...filtered.map(item => [stockDate, item.id, item.name, item.zone ?? item.storageType, item.closing, item.unit, item.fifoBatchId ?? "", item.fifoExpiry ?? "", item.supplier]),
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
    <p className="notice">{t("SKU snapshot quantities are per ingredient, not individual lot balances. FIFO fields describe only the oldest lot.")}</p>
    {snapshot && snapshot.items.some(item=>!item.zone) && <p className="notice warning">{t("Some storage categories are unknown. These items remain in the table under Unassigned.")}</p>}
    {!result ? <p className="notice" role="status">{t("Loading stock from Supabase…")}</p>
      : result.failed ? <p className="notice warning" role="alert">{t(result.permissionDenied ? "Permission denied reading inventory. Check SKU and SKU_Master access." : "Could not load stock. Check read access to SKU and SKU_Master, then refresh.")}</p>
      : !snapshot ? <p className="notice" role="status">{t("No stock rows are visible for this date. Choose another date or check your Supabase permissions.")}</p>
      : view === "rack" ? <StorageRoom snapshot={snapshot} zone={rackZone} onZone={setRackZone} onOpenItem={setSelected} />
      : view === "daily" ? <DailyStock snapshot={snapshot} />
      : <div id="inventory-activity" className="inventory-table-view">
        <Panel title="Stock on hand" actions={<button type="button" className="button compact" onClick={exportStock}>
          <Download size={16} aria-hidden="true" />{t("Download inventory CSV")}
        </button>}>
          <div className="filter-bar panel-filters">
            <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" placeholder={t("Search ingredients or SKU")} aria-label={t("Search ingredients or SKU")} value={query} onChange={event => setQuery(event.target.value)} /></div>
            <Select aria-label={t("Storage zone")} value={zone} onChange={event => setZone(event.target.value)}><option value="all">{t("All zones")}</option><option value="unassigned">{t("Unassigned")}</option>{zones.map(value => <option key={value} value={value}>{t(value)}</option>)}</Select>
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
