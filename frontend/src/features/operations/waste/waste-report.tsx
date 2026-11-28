"use client";

import { useEffect, useState } from "react";
import { ClipboardList, Download, Pencil, Plus, RefreshCw, Search, Timer, Trash2 } from "lucide-react";
import { BreakdownChart } from "@/components/breakdown-chart";
import { SupabaseAccountGate } from "@/components/supabase-account-gate";
import { Badge, Empty, Field, Metric, PageHeading, Panel, Select, TableScroll } from "@/components/ui";
import { addDays, downloadCsv, downloadFeatures, isDate, localDate, money, number, percent, round, total } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";
import styles from "@/features/insights.module.css";
import { LiveOperations } from "../live-operations";
import { OperationsDatabaseLink } from "../database-link";
import { loadWasteReport, type WasteEntry } from "./data";
import { WasteDialog } from "./waste-dialog";

const description = "Waste records from Supabase.";
type DateRange = { from: string; through: string };
type ReportResult = { range: DateRange; records: WasteEntry[]; failed?: boolean };

export function WasteReport() {
 const [source,setSource]=useState<"current"|"history">("current");
 const {language}=useLanguage();
 return <><div className="filter-bar"><label className="field"><span>Supabase</span><Select aria-label="Waste source" value={source} onChange={event=>setSource(event.target.value as typeof source)}><option value="current">{language==='th'?'ของเสียจากสต็อกปัจจุบัน':'Current stock waste'}</option><option value="history">{language==='th'?'ประวัติของเสีย':'Historical waste'}</option></Select></label></div>{source==='current'?<LiveOperations initialSection="waste"/>:<HistoricalWasteReport/>}</>;
}
function HistoricalWasteReport() {
  return <SupabaseAccountGate title="Waste report" description={description} prompt="Sign in to view waste"
    message="Use your Supabase account to view the waste report." signInHref="/login/?next=%2Fwaste%2F">
    <WasteReportContent />
  </SupabaseAccountGate>;
}

function WasteReportContent() {
  const { t } = useLanguage();
  const today = localDate();
  const [range, setRange] = useState<DateRange>(() => ({ from: addDays(today, -29), through: today }));
  const [response, setResponse] = useState<ReportResult>();
  const [canLog, setCanLog] = useState(false);
  const [dialog, setDialog] = useState<"log" | WasteEntry | null>(null);
  const [notice, setNotice] = useState("");
  const validRange = isDate(range.from) && isDate(range.through) && range.from <= range.through;
  const result = response?.range === range ? response : undefined;

  useEffect(() => {
    const controller = new AbortController();
    async function checkAccess() {
      try {
        const { data, error } = await getSupabaseClient().rpc("can_log_waste").abortSignal(controller.signal);
        if (!controller.signal.aborted) setCanLog(!error && data === true);
      } catch {
        if (!controller.signal.aborted) setCanLog(false);
      }
    }
    void checkAccess();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!validRange) return;
    const controller = new AbortController();
    async function load() {
      try {
        const records = await loadWasteReport(getSupabaseClient(), range.from, range.through, controller.signal);
        if (!controller.signal.aborted) setResponse({ range, records });
      } catch {
        if (!controller.signal.aborted) setResponse({ range, records: [], failed: true });
      }
    }
    void load();
    return () => controller.abort();
  }, [range, validRange]);

  function onSaved(date: string) {
    setDialog(null);
    setNotice(dialog === "log" ? "Waste saved to Supabase." : "Waste entry updated in Supabase.");
    setRange(validRange ? {
      from: date < range.from ? date : range.from,
      through: date > range.through ? date : range.through,
    } : { from: date, through: date });
  }

  function onDeleted() {
    setDialog(null);
    setNotice("Waste entry deleted from Supabase.");
    setRange(previous => ({ ...previous }));
  }

  return <div className={styles.page}>
    <PageHeading title="Waste report" description={description}
      actions={<>
        <OperationsDatabaseLink section="waste" />
        {canLog && <button type="button" className="button primary" onClick={() => { setNotice(""); setDialog("log"); }}><Plus size={16} aria-hidden="true" />{t("Log Waste")}</button>}
        <button type="button" className="button" disabled={!validRange || !result} onClick={() => setRange({ ...range })}><RefreshCw size={16} aria-hidden="true" />{t("Refresh")}</button>
      </>} />
    {notice && <p className="notice" role="status">{t(notice)}</p>}
    <div className={styles.filterRail}>
      <Field label="Start date"><input type="date" value={range.from} max={range.through || undefined}
        onChange={event => setRange(previous => ({ ...previous, from: event.target.value }))} /></Field>
      <Field label="End date"><input type="date" value={range.through} min={range.from || undefined}
        onChange={event => setRange(previous => ({ ...previous, through: event.target.value }))} /></Field>
    </div>
    {!validRange ? <p className="notice warning" role="alert">{t("Select a valid date range.")}</p>
      : !result ? <p className="notice" role="status">{t("Loading waste from Supabase…")}</p>
      : result.failed ? <p className="notice warning" role="alert">{t("Could not load waste. Check read access to WasteReport, then refresh.")}</p>
      : result.records.length ? <WasteReportTables records={result.records} onEdit={canLog ? entry => { setNotice(""); setDialog(entry); } : undefined} />
      : <p className="notice" role="status">{t("No waste rows are visible for this date range. Check the dates or your Supabase permissions.")}</p>}
    {dialog && <WasteDialog entry={dialog === "log" ? undefined : dialog} onClose={() => setDialog(null)} onSaved={onSaved} onDeleted={onDeleted} />}
  </div>;
}

function dailyKey(row: WasteEntry) {
  return JSON.stringify([row.date, row.skuId, row.unit]);
}

function WasteReportTables({ records, onEdit }: { records: WasteEntry[]; onEdit?: (entry: WasteEntry) => void }) {
  const { formatDate, t } = useLanguage();
  const [reason, setReason] = useState("all");
  const [query, setQuery] = useState("");
  const reasonCosts = new Map<string, number>();
  for (const record of records) reasonCosts.set(record.reason, (reasonCosts.get(record.reason) ?? 0) + record.cost);
  const series = [...reasonCosts].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  const totalLoss = total(records.map(record => record.cost));

  const search = query.trim().toLowerCase();
  const rows = records.filter(row => (reason === "all" || row.reason === reason) &&
    [row.name, row.skuId, row.batchId].some(value => value.toLowerCase().includes(search)));
  const daily = new Map<string, { row: WasteEntry; quantity: number; cost: number; entries: number }>();
  for (const row of rows) {
    const key = dailyKey(row);
    const group = daily.get(key) ?? { row, quantity: 0, cost: 0, entries: 0 };
    group.quantity += row.quantity;
    group.cost += row.cost;
    group.entries++;
    daily.set(key, group);
  }

  function exportWaste() {
    downloadCsv("stocksophie-waste.csv", [
      ["Date", "Ingredient", "SKU", "Batch", "Quantity", "Unit", "Reason", "Cost USD"],
      ...rows.map(row => [row.date, row.name, row.skuId, row.batchId, row.quantity, row.unit, row.reason, row.cost]),
    ]);
  }

  function exportWasteFeatures() {
    downloadFeatures("waste", ["waste_id", "date", "ingredient_id", "batch_id", "quantity", "unit", "reason", "cost_usd",
      "received_on", "expiry", "days_since_receipt", "days_until_expiry", "current_bom_menu_ids", "daily_ingredient_quantity",
      "daily_ingredient_cost_usd", "daily_ingredient_entries"], rows.map(row => {
      const group = daily.get(dailyKey(row))!;
      return [row.id, row.date, row.skuId, row.batchId, row.quantity, row.unit, row.reason, row.cost,
        "", "", "", "", "", group.quantity, round(group.cost), group.entries];
    }));
  }

  return <>
    <div className="metrics three">
      <Metric label={t("Logged waste cost")} value={money(totalLoss)} icon={Trash2} />
      <Metric label={t("Waste entries")} value={number(records.length)} icon={ClipboardList} />
      <Metric label={t("Largest loss by reason")} value={t(series[0].name)} icon={Timer}><span>{money(series[0].value)}</span></Metric>
    </div>
    <div className={styles.mainGrid}>
      <Panel title="Waste by reason" description="Waste cost for the selected dates.">
        <BreakdownChart data={series.map(row => ({ ...row, name: t(row.name) }))} label={t("Waste cost by reason")} series={t("Waste cost")} currency accent="var(--chart-waste-bars)" />
      </Panel>
      <Panel title="Share of total loss">
        {totalLoss > 0 ? <ol className={styles.ranking}>{series.map(({ name, value }) => {
          const share = value / totalLoss * 100;
          return <li key={name} className={styles.rankedItem}>
            <div className={styles.rankedHeading}><span className={styles.rankedName}>{t(name)}</span><span className={styles.rankedUnits}>{percent(share)}</span></div>
            <div className={styles.barTrack} aria-hidden="true"><span style={{ width: share + "%" }} /></div>
          </li>;
        })}</ol> : <Empty message="There is no recorded waste cost." />}
      </Panel>
    </div>
    <Panel title="Waste log" actions={<button type="button" className="button" onClick={exportWaste} disabled={!rows.length}><Download size={16} aria-hidden="true" />{t("Export CSV")}</button>}>
      <div className="filter-bar panel-filters">
        <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" placeholder={t("Search ingredients or batches")} aria-label={t("Search waste log")} value={query} onChange={event => setQuery(event.target.value)} /></div>
        <Select aria-label={t("Waste reason")} value={reason} onChange={event => setReason(event.target.value)}>
          <option value="all">{t("All reasons")}</option>{series.map(({ name }) => <option key={name} value={name}>{t(name)}</option>)}
        </Select>
      </div>
      {rows.length ? <TableScroll label={t("Waste log table")}><table>
        <thead><tr><th>{t("Waste date")}</th><th>{t("Ingredient / batch")}</th><th>{t("Reason")}</th><th className="numeric">{t("Quantity")}</th><th className="numeric">{t("Cost")}</th>{onEdit && <th>{t("Actions")}</th>}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td>{formatDate(row.date, true)}</td><td><span className="stacked-data"><strong>{row.name}</strong><small>{row.skuId} · {row.batchId}</small></span></td>
          <td><Badge tone={row.reason === "Expired" ? "info" : "neutral"}>{t(row.reason)}</Badge></td>
          <td className="numeric">{number(row.quantity, 6)} {t(row.unit)}</td><td className="numeric">{money(row.cost)}</td>
          {onEdit && <td><button type="button" className="button compact" aria-label={t("Edit {1}", row.batchId)} onClick={() => onEdit(row)}>
            <Pencil size={13} aria-hidden="true" />{t("Edit")}
          </button></td>}
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message="No waste records match these filters." />}
    </Panel>
    <Panel title="Waste by ingredient and day" description="The waste log filters also apply here."
      actions={<button type="button" className="button" onClick={exportWasteFeatures} disabled={!rows.length}><Download size={16} aria-hidden="true" />{t("Export waste features")}</button>}>
      {daily.size ? <TableScroll label={t("Daily waste by ingredient")}><table>
        <thead><tr><th>{t("Date")}</th><th>{t("Ingredient")}</th><th className="numeric">{t("Entries")}</th><th className="numeric">{t("Quantity")}</th><th className="numeric">{t("Cost")}</th></tr></thead>
        <tbody>{[...daily.entries()].map(([key, group]) => <tr key={key}>
          <td>{formatDate(group.row.date, true)}</td><td>{group.row.name}</td><td className="numeric">{number(group.entries)}</td>
          <td className="numeric">{number(group.quantity, 6)} {t(group.row.unit)}</td><td className="numeric">{money(group.cost)}</td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message="No waste records match these filters." />}
    </Panel>
  </>;
}
