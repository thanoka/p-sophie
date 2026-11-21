"use client";

import { useState } from "react";
import { ClipboardList, Download, Plus, Search, Timer, Trash2 } from "lucide-react";
import { BreakdownChart } from "@/components/breakdown-chart";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, Metric, PageHeading, Panel, Select, TableScroll } from "@/components/ui";
import { dateLabel, demo, downloadCsv, money, number, percent, round, total } from "@/lib/demo";
import { WasteDialog } from "./waste-dialog";
import styles from "./insights.module.css";

export function WasteReport() {
  const { state, notify } = useDemo();
  const [reason, setReason] = useState("all");
  const [query, setQuery] = useState("");
  const [showLog, setShowLog] = useState(false);
  const summary = new Map<string, number>();
  for (const record of state.waste) summary.set(record.reason, (summary.get(record.reason) ?? 0) + record.cost);
  const series = [...summary].map(([name, value]) => ({ name, value: round(value) })).sort((a, b) => b.value - a.value);
  const totalLoss = total(state.waste.map(record => record.cost));
  const rows = state.waste.map(record => ({
    ...record, ingredient: state.ingredients.find(ingredient => ingredient.id === record.ingredientId)!,
  })).filter(record => (reason === "all" || record.reason === reason) &&
    `${record.ingredient.name} ${record.batchId}`.toLowerCase().includes(query.trim().toLowerCase()));

  function exportWaste() {
    downloadCsv("stocksophie-waste.csv", [
      ["Date", "Ingredient", "Batch", "Quantity", "Unit", "Reason", "Cost USD", "Note"],
      ...rows.map(row => [row.date, row.ingredient.name, row.batchId, row.quantity, row.ingredient.unit, row.reason, row.cost, row.note]),
    ]);
    notify("Waste report downloaded.");
  }

  return <div className={styles.page}>
    <PageHeading title="Waste report" description="Track discarded stock and see where losses come from."
      actions={<button type="button" className="button primary" onClick={() => setShowLog(true)} disabled={!state.batches.some(batch => batch.quantity > 0)}><Plus size={17} />Log waste</button>} />
    <div className="metrics three">
      <Metric label="Logged waste cost" value={money(totalLoss)} icon={Trash2}><span>All recorded entries</span></Metric>
      <Metric label="Waste entries" value={number(state.waste.length)} icon={ClipboardList}><span>Across all storage zones</span></Metric>
      <Metric label="Largest loss by reason" value={series[0]?.name ?? "—"} icon={Timer}><span>{series[0] ? money(series[0].value) : "No waste recorded"}</span></Metric>
    </div>
    <div className={styles.mainGrid}>
      <Panel title="Waste by reason" description="Cost of all recorded waste, grouped by reason">
        {series.length ? <BreakdownChart data={series} label="Waste cost by reason" series="Waste cost" currency /> : <Empty message="Log stock waste to see the breakdown." />}
      </Panel>
      <Panel title="Share of total loss">
        {totalLoss > 0 ? <ol className={styles.ranking}>{series.map(({ name, value }) => {
          const share = value / totalLoss * 100;
          return <li key={name} className={styles.rankedItem}>
            <div className={styles.rankedHeading}><span className={styles.rankedName}>{name}</span><span className={styles.rankedUnits}>{percent(share)}</span></div>
            <div className={styles.barTrack} aria-hidden="true"><span style={{ width: `${share}%` }} /></div>
          </li>;
        })}</ol> : <Empty message="There is no recorded waste cost." />}
      </Panel>
    </div>
    <Panel title="Waste log" actions={
      <button type="button" className="button" onClick={exportWaste} disabled={!rows.length}><Download size={16} />Export CSV</button>
    }>
      <div className="filter-bar panel-filters">
        <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" placeholder="Search ingredients or batches" aria-label="Search waste log" value={query} onChange={event => setQuery(event.target.value)} /></div>
        <Select aria-label="Waste reason" value={reason} onChange={event => setReason(event.target.value)}>
          <option value="all">All reasons</option>{series.map(({ name }) => <option key={name}>{name}</option>)}
        </Select>
      </div>
      {rows.length ? <TableScroll label="Waste log table"><table>
        <thead><tr><th>Date</th><th>Ingredient / batch</th><th>Reason</th><th className="numeric">Quantity</th><th className="numeric">Cost</th><th>Note</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td>{dateLabel(row.date)}</td><td><span className="stacked-data"><strong>{row.ingredient.name}</strong><small>{row.batchId}</small></span></td>
          <td><Badge tone={row.reason === "Expired" ? "info" : "neutral"}>{row.reason}</Badge></td>
          <td className="numeric">{number(row.quantity, 2)} {row.ingredient.unit}</td><td className="numeric">{money(row.cost)}</td><td>{row.note || "—"}</td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message="No waste records match these filters." />}
    </Panel>
    <footer className="page-footer">Demo snapshot as of {dateLabel(demo.asOf, true)}.</footer>
    {showLog && <WasteDialog onClose={() => setShowLog(false)} onSaved={() => { setReason("all"); setQuery(""); }} />}
  </div>;
}
