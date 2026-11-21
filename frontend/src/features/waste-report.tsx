"use client";

import Link from "next/link";
import { useState } from "react";
import { ClipboardList, Download, Plus, Search, Timer, Trash2 } from "lucide-react";
import { BreakdownChart } from "@/components/breakdown-chart";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, Metric, PageHeading, Panel, Select, TableScroll } from "@/components/ui";
import { dateLabel, daysBetween, downloadCsv, downloadFeatures, money, number, percent, round, total } from "@/lib/demo";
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
  const batches = new Map(state.batches.map(batch => [batch.id, batch]));
  const ingredients = new Map(state.ingredients.map(ingredient => [ingredient.id, ingredient]));
  const rows = state.waste.map(record => ({
    ...record, ingredient: ingredients.get(record.ingredientId)!,
    expiry: record.batchExpiry ?? batches.get(record.batchId)?.expiry,
    receivedOn: record.batchReceivedOn ?? batches.get(record.batchId)?.receivedOn,
  })).filter(record => (reason === "all" || record.reason === reason) &&
    `${record.ingredient.name} ${record.batchId}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date));
  const menusByIngredient = new Map<string, { id: string; name: string }[]>();
  for (const item of state.menu) {
    for (const line of item.recipe) {
      const menus = menusByIngredient.get(line.ingredientId) ?? [];
      menus.push({ id: item.id, name: item.name });
      menusByIngredient.set(line.ingredientId, menus);
    }
  }
  const daily = new Map<string, { date: string; ingredient: typeof rows[number]["ingredient"]; quantity: number; cost: number; entries: number }>();
  for (const row of rows) {
    const key = `${row.date}/${row.ingredientId}`;
    const group = daily.get(key) ?? { date: row.date, ingredient: row.ingredient, quantity: 0, cost: 0, entries: 0 };
    group.quantity += row.quantity;
    group.cost += row.cost;
    group.entries++;
    daily.set(key, group);
  }

  function exportWaste() {
    downloadCsv("stocksophie-waste.csv", [
      ["Date", "Ingredient", "Batch", "Quantity", "Unit", "Reason", "Cost USD", "Note"],
      ...rows.map(row => [row.date, row.ingredient.name, row.batchId, row.quantity, row.ingredient.unit, row.reason, row.cost, row.note]),
    ]);
    notify("Waste report downloaded.");
  }

  function exportWasteFeatures() {
    downloadFeatures("waste", ["waste_id", "date", "ingredient_id", "batch_id", "quantity", "unit", "reason", "cost_usd",
      "received_on", "expiry", "days_since_receipt", "days_until_expiry", "current_bom_menu_ids", "daily_ingredient_quantity",
      "daily_ingredient_cost_usd", "daily_ingredient_entries"], rows.map(row => {
      const group = daily.get(`${row.date}/${row.ingredientId}`)!;
      return [row.id, row.date, row.ingredientId, row.batchId, row.quantity, row.ingredient.unit, row.reason, row.cost, row.receivedOn ?? "",
        row.expiry ?? "", row.receivedOn ? daysBetween(row.receivedOn, row.date) : "", row.expiry ? daysBetween(row.date, row.expiry) : "",
        (menusByIngredient.get(row.ingredientId) ?? []).map(item => item.id).join("|"), round(group.quantity), round(group.cost), group.entries];
    }));
  }

  return <div className={styles.page}>
    <PageHeading title="Waste report" description="Track discarded stock and see where losses come from."
      actions={<button type="button" className="button primary" onClick={() => setShowLog(true)} disabled={!state.batches.some(batch => batch.quantity > 0)}><Plus size={17} />Log waste</button>} />
    <div className="metrics three">
      <Metric label="Logged waste cost" value={money(totalLoss)} icon={Trash2}><span>All recorded entries</span></Metric>
      <Metric label="Waste entries" value={number(state.waste.length)} icon={ClipboardList}><span>Across all storage zones</span></Metric>
      <Metric label="Largest loss by reason" value={series[0]?.name ?? "—"} icon={Timer}><span>{series[0] ? money(series[0].value) : "No waste recorded"}</span></Metric>
    </div>
    <Panel className="flow-added" title="Waste by ingredient and day" description="Menu links use the current recipes. The waste log filters also apply here."
      actions={<button type="button" className="button" onClick={exportWasteFeatures} disabled={!rows.length}><Download size={16} aria-hidden="true" />Export waste features</button>}>
      {daily.size ? <TableScroll label="Daily waste by ingredient"><table>
        <thead><tr><th>Date</th><th>Ingredient</th><th className="numeric">Entries</th><th className="numeric">Quantity</th><th className="numeric">Cost</th><th>Menu items using ingredient</th></tr></thead>
        <tbody>{[...daily.values()].map(group => {
          const menus = menusByIngredient.get(group.ingredient.id) ?? [];
          return <tr key={`${group.date}/${group.ingredient.id}`}>
            <td>{dateLabel(group.date, true)}</td><td>{group.ingredient.name}</td><td className="numeric">{number(group.entries)}</td>
            <td className="numeric">{number(group.quantity, 2)} {group.ingredient.unit}</td><td className="numeric">{money(group.cost)}</td>
            <td>{menus.length ? <span className="stacked-data">{menus.map(item => <Link key={item.id} className="table-link" href={`/menu/#menu-${item.id}`}>{item.name}</Link>)}</span> : "—"}</td>
          </tr>;
        })}</tbody>
      </table></TableScroll> : <Empty message="No waste records match these filters." />}
    </Panel>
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
        <thead><tr><th>Waste date</th><th>Ingredient / batch</th><th className="flow-added">Batch dates</th><th>Reason</th><th className="numeric">Quantity</th><th className="numeric">Cost</th><th>Note</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td>{dateLabel(row.date, true)}</td><td><span className="stacked-data"><strong>{row.ingredient.name}</strong><small>{row.batchId}</small></span></td>
          <td><span className="stacked-data"><small className="flow-added">Received {row.receivedOn ? dateLabel(row.receivedOn, true) : "—"}</small><small className="flow-added">Use by {row.expiry ? dateLabel(row.expiry, true) : "—"}</small></span></td>
          <td><Badge tone={row.reason === "Expired" ? "info" : "neutral"}>{row.reason}</Badge></td>
          <td className="numeric">{number(row.quantity, 2)} {row.ingredient.unit}</td><td className="numeric">{money(row.cost)}</td><td>{row.note || "—"}</td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message="No waste records match these filters." />}
    </Panel>
    {showLog && <WasteDialog onClose={() => setShowLog(false)} onSaved={() => { setReason("all"); setQuery(""); }} />}
  </div>;
}
