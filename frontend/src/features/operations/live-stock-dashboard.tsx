"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { CalendarDays, Download, Search, Table2, Warehouse } from "lucide-react";
import { Badge, Empty, Modal, PageHeading, Panel, Select, TableScroll, useRevealRow } from "@/components/ui";
import { StorageRoomView, type StoredBatch } from "@/features/storage-room";
import { daysBetween, downloadCsv, number, zones, type Zone } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import {storageZone} from "./inventory/storage-zone";
import type { IngredientOption, LotRow } from "./production";

export function LiveStockDashboard({ lots, ingredients, storageTypes, controls, rackActions, status, onLogWaste }: {
  lots: LotRow[]; ingredients: IngredientOption[]; storageTypes: { SKU_ID: string; Storage_Type: string | null }[];
  controls: ReactNode; rackActions?: ReactNode; status?: ReactNode; onLogWaste?: (lot: LotRow) => void;
}) {
  const { t, formatDate } = useLanguage();
  const [mode, setMode] = useState<"rack" | "table">("rack");
  const [zone, setZone] = useState<Zone>("Dry");
  const [tableZone, setTableZone] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedLotId, setSelectedLotId] = useState<string>();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const visibleLots=lots.filter(lot=>lot.received_on<=today);
  const expiresIn = (expiry: string) => daysBetween(today, expiry);
  const catalog = new Map(ingredients.map(ingredient => [ingredient.sku_id, ingredient]));
  const storage = new Map(storageTypes.map(item => [item.SKU_ID, storageZone(item.Storage_Type)]));
  const label = (sku: string) => catalog.get(sku)?.sku_name ?? sku;
  const lotUnit = (sku: string) => catalog.get(sku)?.unit ?? "";
  const entries: StoredBatch[] = visibleLots.map(lot => ({
    batch: { id: lot.id, ingredientId: lot.sku_id, quantity: lot.available, expiry: lot.expires_on, receivedOn: lot.received_on },
    reference: lot.lot_code,
    ingredient: { name: label(lot.sku_id), unit: lotUnit(lot.sku_id), zone: storage.get(lot.sku_id) ?? "" },
  }));
  const selected = lots.find(lot => lot.id === selectedLotId);
  const search = query.trim().toLowerCase();
  const matches = visibleLots.filter(lot => (tableZone === "all" || (tableZone==="unassigned" ? !storage.get(lot.sku_id) : storage.get(lot.sku_id) === tableZone)) &&
    `${lot.sku_id} ${label(lot.sku_id)} ${lot.lot_code}`.toLowerCase().includes(search));
  useRevealRow("stock-", () => { setMode("table"); setTableZone("all"); setQuery(""); });

  function exportStock() {
    downloadCsv("stocksophie-inventory.csv", [["SKU", "Ingredient", "Batch", "Zone", "Available quantity", "Unit", "Use by"],
      ...matches.map(lot => [lot.sku_id, label(lot.sku_id), lot.lot_code, storage.get(lot.sku_id) ?? "", lot.available, lotUnit(lot.sku_id), lot.expires_on])]);
  }

  return <>
    <PageHeading title="Storage room" description="Manage dry, chilled, and frozen stock." actions={<>
      {controls}
      <div className="segmented inventory-view-toggle" role="group" aria-label={t("Storage view")}>
        <button type="button" aria-pressed={mode === "rack"} onClick={() => setMode("rack")}><Warehouse size={16} aria-hidden="true" />{t("Rack")}</button>
        <button type="button" aria-pressed={mode === "table"} onClick={() => setMode("table")}><Table2 size={16} aria-hidden="true" />{t("Table")}</button>
        <a className="button compact" href="/inventory/#daily-stock"><CalendarDays size={16} aria-hidden="true" />{t("Daily stock")}</a>
      </div>
    </>} />
    {status}
    {visibleLots.some(lot=>!storage.get(lot.sku_id)) && <p className="notice warning">{t("Some storage categories are unknown. These items remain in the table under Unassigned.")} <button type="button" className="table-link text-button" onClick={()=>{setMode("table");setTableZone("unassigned");}}>{t("View unassigned lots")}</button></p>}
    {!!visibleLots.length && !entries.some(entry=>entry.ingredient.zone===zone&&entry.batch.quantity>0) && mode==="rack" && <p role="status" className="notice">{t("No positive lots in the selected storage category. Other categories or unassigned lots may still have stock.")}</p>}
    {mode === "rack" ? <StorageRoomView zone={zone} onZone={setZone} onOpenBatch={entry => setSelectedLotId(entry.batch.id)}
      entries={entries} expiresIn={expiresIn} actions={rackActions} /> :
      <div id="inventory-activity" className="inventory-table-view">
        <Panel title="Stock and replenishments" actions={<>
          <Link className="button compact" href="/operations/#purchasing">{t("Replenishments")}</Link>
          <button type="button" className="icon-button outline" onClick={exportStock} disabled={!matches.length} aria-label={t("Download inventory CSV")}><Download size={17} /></button>
        </>}>
          <div className="filter-bar panel-filters">
            <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" placeholder={t("Search ingredients or batches")} aria-label={t("Search ingredients or batches")} value={query} onChange={event => setQuery(event.target.value)} /></div>
            <Select aria-label={t("Storage zone")} value={tableZone} onChange={event => setTableZone(event.target.value)}>
              <option value="all">{t("All zones")}</option><option value="unassigned">{t("Unassigned")}</option>
              {zones.map(value => <option key={value} value={value}>{t(value)}</option>)}
            </Select>
          </div>
          {matches.length ? <TableScroll label={t("Stock on hand table")} className="stock-grid"><table role="table">
            <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">{t("Ingredient")}</th><th scope="col" role="columnheader">{t("Batch")}</th><th scope="col" role="columnheader">{t("Storage")}</th><th scope="col" role="columnheader" className="numeric">{t("Available quantity")}</th><th scope="col" role="columnheader">{t("Use by")}</th><th scope="col" role="columnheader"><span className="sr-only">{t("Actions")}</span></th></tr></thead>
            <tbody role="rowgroup">{matches.map(lot => <tr role="row" key={lot.id}>
              <th scope="row" role="rowheader"><button className="table-link text-button" onClick={() => setSelectedLotId(lot.id)} type="button">{label(lot.sku_id)}</button></th>
              <td role="cell"><span className="stock-grid-label" aria-hidden="true">{t("Batch")}</span>{lot.lot_code}</td><td role="cell"><span className="stock-grid-label" aria-hidden="true">{t("Storage")}</span>{t(storage.get(lot.sku_id) ?? "Unassigned")}</td>
              <td className="numeric" role="cell"><span className="stock-grid-label" aria-hidden="true">{t("Available quantity")}</span>{number(lot.available, 3)} {lotUnit(lot.sku_id)}</td>
              <td role="cell"><span className="stock-grid-label" aria-hidden="true">{t("Use by")}</span><Badge tone={expiresIn(lot.expires_on) <= 0 ? "red" : "neutral"}>{formatDate(lot.expires_on, true)}</Badge></td>
              <td role="cell" className="stock-grid-action">{onLogWaste && lot.available > 0 && <button className="button compact" type="button" onClick={() => onLogWaste(lot)}>{t("Log waste")}</button>}</td>
            </tr>)}</tbody>
          </table></TableScroll> : <Empty message={lots.length ? "No ingredients match these filters." : "No live lots yet. Enter confirmed opening stock or receive a purchase order."} />}
        </Panel>
      </div>}
    {selected && <Modal title={label(selected.sku_id)} description={selected.lot_code} onClose={() => setSelectedLotId(undefined)}>
      <div className="stacked-data"><span>{t("Available quantity")} · {number(selected.available, 3)} {lotUnit(selected.sku_id)}</span>
        <span>{t("Received on")} · {formatDate(selected.received_on, true)}</span><span>{t("Use by")} · {formatDate(selected.expires_on, true)}</span></div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={() => setSelectedLotId(undefined)}>{t("Done")}</button>
        {onLogWaste && selected.available > 0 && <button type="button" className="button primary" onClick={() => {
          setSelectedLotId(undefined); onLogWaste(selected);
        }}>{t("Log waste from batch")}</button>}
      </div>
    </Modal>}
  </>;
}
