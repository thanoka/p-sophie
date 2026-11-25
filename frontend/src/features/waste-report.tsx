"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ClipboardList, Download, Plus, Search, Timer, Trash2 } from "lucide-react";
import { BreakdownChart } from "@/components/breakdown-chart";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, Metric, PageHeading, Panel, Select, TableScroll } from "@/components/ui";
import { daysBetween, downloadCsv, downloadFeatures, money, number, percent, round, total } from "@/lib/demo";
import { OperationsDatabaseLink } from "./operations/database-link";
import { WasteDialog } from "./waste-dialog";
import styles from "./insights.module.css";
import { useLanguage } from "@/lib/language";

type ReportIngredient = { id: string; name: string; unit: string };
export type WasteReportRecord = {
  id: string; date: string; ingredientId: string; ingredient: ReportIngredient;
  batchId: string; batchReference?: string; reason: string; quantity: number; cost: number | null;
  note?: string; receivedOn?: string; expiry?: string;
};
type ReportMenu = { id: string; name: string; recipe: { ingredientId: string }[] };

export function WasteReport() {
  const { state, notify } = useDemo();
  const [showLog, setShowLog] = useState(false);
  const batches = new Map(state.batches.map(batch => [batch.id, batch]));
  const ingredients = new Map(state.ingredients.map(ingredient => [ingredient.id, ingredient]));
  const records = state.waste.map(record => ({
    ...record,
    ingredient: ingredients.get(record.ingredientId) ?? { id: record.ingredientId, name: record.ingredientId, unit: "" },
    expiry: record.batchExpiry ?? batches.get(record.batchId)?.expiry,
    receivedOn: record.batchReceivedOn ?? batches.get(record.batchId)?.receivedOn,
  }));
  return <WasteReportView records={records} menu={state.menu}
    actions={<OperationsDatabaseLink section="waste" />} notify={notify}
    log={{ open: () => setShowLog(true), enabled: state.batches.some(batch => batch.quantity > 0) }}
    renderLog={reset => showLog && <WasteDialog onClose={() => setShowLog(false)} onSaved={reset} />} />;
}

export function WasteReportView({ records, menu, actions, status, log, renderLog, notify }: {
  records: WasteReportRecord[]; menu?: ReportMenu[]; actions?: ReactNode; status?: ReactNode;
  log?: { open: () => void; enabled: boolean; emptyHint?: string };
  renderLog?: (reset: () => void) => ReactNode; notify?: (message: string) => void;
}) {
  const { formatDate, t } = useLanguage();
  const [reason, setReason] = useState("all");
  const [query, setQuery] = useState("");
  const summary = new Map<string, number>();
  for (const record of records) {
    if (record.cost !== null) summary.set(record.reason, (summary.get(record.reason) ?? 0) + record.cost);
  }
  const reasons = [...new Set(records.map(record => record.reason))].sort();
  const series = [...summary].map(([name, value]) => ({ name, value: round(value) })).sort((a, b) => b.value - a.value);
  const totalLoss = total([...summary.values()]);
  const rows = records.filter(record => (reason === "all" || record.reason === reason) &&
    `${record.ingredient.name} ${record.batchReference ?? record.batchId}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date));
  const menusByIngredient = new Map<string, { id: string; name: string }[]>();
  for (const item of menu ?? []) {
    for (const line of item.recipe) {
      const menus = menusByIngredient.get(line.ingredientId) ?? [];
      menus.push({ id: item.id, name: item.name });
      menusByIngredient.set(line.ingredientId, menus);
    }
  }
  const daily = new Map<string, { date: string; ingredient: typeof rows[number]["ingredient"]; quantity: number; cost: number | null; entries: number }>();
  for (const row of rows) {
    const key = `${row.date}/${row.ingredientId}`;
    const group = daily.get(key) ?? { date: row.date, ingredient: row.ingredient, quantity: 0, cost: null, entries: 0 };
    group.quantity += row.quantity;
    if (row.cost !== null) group.cost = (group.cost ?? 0) + row.cost;
    group.entries++;
    daily.set(key, group);
  }

  function exportWaste() {
    downloadCsv("stocksophie-waste.csv", [
      ["Date", "Ingredient", "Batch", "Quantity", "Unit", "Reason", "Cost USD", "Note"],
      ...rows.map(row => [row.date, row.ingredient.name, row.batchReference ?? row.batchId, row.quantity, row.ingredient.unit, row.reason, row.cost ?? "", row.note ?? ""]),
    ]);
    notify?.("Waste report downloaded.");
  }

  function exportWasteFeatures() {
    downloadFeatures("waste", ["waste_id", "date", "ingredient_id", "batch_id", "quantity", "unit", "reason", "cost_usd",
      "received_on", "expiry", "days_since_receipt", "days_until_expiry", "current_bom_menu_ids", "daily_ingredient_quantity",
      "daily_ingredient_cost_usd", "daily_ingredient_entries"], rows.map(row => {
      const group = daily.get(`${row.date}/${row.ingredientId}`)!;
      return [row.id, row.date, row.ingredientId, row.batchId, row.quantity, row.ingredient.unit, row.reason, row.cost ?? "", row.receivedOn ?? "",
        row.expiry ?? "", row.receivedOn ? daysBetween(row.receivedOn, row.date) : "", row.expiry ? daysBetween(row.date, row.expiry) : "",
        (menusByIngredient.get(row.ingredientId) ?? []).map(item => item.id).join("|"), round(group.quantity), group.cost === null ? "" : round(group.cost), group.entries];
    }));
  }

  return <div className={styles.page}>
    <PageHeading title={t("Waste report")} description={t("Track discarded stock and see where losses come from.")}
      actions={<>{actions}{log && <button type="button" className="button primary" onClick={log.open} disabled={!log.enabled}><Plus size={17} />{t("Log waste")}</button>}</>} />
    {log && !log.enabled && log.emptyHint && <p className="notice">{t(log.emptyHint)} <Link className="table-link" href="/inventory/">{t("Storage room")}</Link></p>}
    {status}
    <div className="metrics three">
      <Metric label={t("Logged waste cost")} value={records.length && !series.length ? "—" : money(totalLoss)} icon={Trash2}><span>{t("All recorded entries")}</span></Metric>
      <Metric label={t("Waste entries")} value={number(records.length)} icon={ClipboardList}><span>{t("Across all storage zones")}</span></Metric>
      <Metric label={t("Largest loss by reason")} value={series[0] ? t(series[0].name) : "—"} icon={Timer}><span>{series[0] ? money(series[0].value) : t("No waste recorded")}</span></Metric>
    </div>
    <Panel title={t("Waste by ingredient and day")} description={t(menu ? "Menu links use the current recipes. The waste log filters also apply here." : "The waste log filters also apply here.")}
      actions={<button type="button" className="button" onClick={exportWasteFeatures} disabled={!rows.length}><Download size={16} aria-hidden="true" />{t("Export waste features")}</button>}>
      {daily.size ? <TableScroll label={t("Daily waste by ingredient")}><table>
        <thead><tr><th>{t("Date")}</th><th>{t("Ingredient")}</th><th className="numeric">{t("Entries")}</th><th className="numeric">{t("Quantity")}</th><th className="numeric">{t("Cost")}</th>{menu && <th>{t("Menu items using ingredient")}</th>}</tr></thead>
        <tbody>{[...daily.values()].map(group => {
          const menus = menusByIngredient.get(group.ingredient.id) ?? [];
          return <tr key={`${group.date}/${group.ingredient.id}`}>
            <td>{formatDate(group.date, true)}</td><td>{group.ingredient.name}</td><td className="numeric">{number(group.entries)}</td>
            <td className="numeric">{number(group.quantity, 2)} {t(group.ingredient.unit)}</td><td className="numeric">{group.cost === null ? "—" : money(group.cost)}</td>
            {menu && <td>{menus.length ? <span className="stacked-data">{menus.map(item => <Link key={item.id} className="table-link" href={`/menu/#menu-${item.id}`}>{item.name}</Link>)}</span> : "—"}</td>}
          </tr>;
        })}</tbody>
      </table></TableScroll> : <Empty message={t("No waste records match these filters.")} />}
    </Panel>
    <div className={styles.mainGrid}>
      <Panel title={t("Waste by reason")} description={t("Cost of all recorded waste, grouped by reason")}>
        {series.length ? <BreakdownChart data={series.map(row => ({ ...row, name: t(row.name) }))} label={t("Waste cost by reason")} series={t("Waste cost")} currency accent="var(--chart-waste-bars)" /> : <Empty message={t("Log stock waste to see the breakdown.")} />}
      </Panel>
      <Panel title={t("Share of total loss")}>
        {totalLoss > 0 ? <ol className={styles.ranking}>{series.map(({ name, value }) => {
          const share = value / totalLoss * 100;
          return <li key={name} className={styles.rankedItem}>
            <div className={styles.rankedHeading}><span className={styles.rankedName}>{t(name)}</span><span className={styles.rankedUnits}>{percent(share)}</span></div>
            <div className={styles.barTrack} aria-hidden="true"><span style={{ width: `${share}%` }} /></div>
          </li>;
        })}</ol> : <Empty message={t("There is no recorded waste cost.")} />}
      </Panel>
    </div>
    <Panel title={t("Waste log")} actions={
      <button type="button" className="button" onClick={exportWaste} disabled={!rows.length}><Download size={16} />{t("Export CSV")}</button>
    }>
      <div className="filter-bar panel-filters">
        <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" placeholder={t("Search ingredients or batches")} aria-label={t("Search waste log")} value={query} onChange={event => setQuery(event.target.value)} /></div>
        <Select aria-label={t("Waste reason")} value={reason} onChange={event => setReason(event.target.value)}>
          <option value="all">{t("All reasons")}</option>{reasons.map(name => <option key={name} value={name}>{t(name)}</option>)}
        </Select>
      </div>
      {rows.length ? <TableScroll label={t("Waste log table")}><table>
        <thead><tr><th>{t("Waste date")}</th><th>{t("Ingredient / batch")}</th><th>{t("Batch dates")}</th><th>{t("Reason")}</th><th className="numeric">{t("Quantity")}</th><th className="numeric">{t("Cost")}</th>{menu && <th>{t("Note")}</th>}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td>{formatDate(row.date, true)}</td><td><span className="stacked-data"><strong>{row.ingredient.name}</strong><small>{row.batchReference ?? row.batchId}</small></span></td>
          <td><span className="stacked-data"><small>{t("Received on")} {row.receivedOn ? formatDate(row.receivedOn, true) : "—"}</small><small>{t("Use by")} {row.expiry ? formatDate(row.expiry, true) : "—"}</small></span></td>
          <td><Badge tone={row.reason === "Expired" ? "info" : "neutral"}>{t(row.reason)}</Badge></td>
          <td className="numeric">{number(row.quantity, 2)} {t(row.ingredient.unit)}</td><td className="numeric">{row.cost === null ? "—" : money(row.cost)}</td>{menu && <td>{row.note || "—"}</td>}
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message={t("No waste records match these filters.")} />}
    </Panel>
    {renderLog?.(() => { setReason("all"); setQuery(""); })}
  </div>;
}
