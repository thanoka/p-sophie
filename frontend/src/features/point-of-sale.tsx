"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Download } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, Field, PageHeading, Panel, TableScroll } from "@/components/ui";
import { dateLabel, downloadCsv, downloadFeatures, money, number, total } from "@/lib/demo";
import { newSaleLines, parsePosCsv, posColumns, salesByDay, salesFeatureRows } from "@/lib/pos";
import styles from "./insights.module.css";

const pageSize = 25;

export function PointOfSale() {
  const { state, update, notify } = useDemo();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [dailyLimit, setDailyLimit] = useState(pageSize);
  const [logLimit, setLogLimit] = useState(pageSize);
  const daily = salesByDay(state.sales);
  const menu = new Map(state.menu.map(item => [item.id, item.name]));
  const campaigns = new Map(state.campaigns.map(item => [item.id, item.name]));
  const log = [...state.sales].sort((a, b) => b.soldAt.localeCompare(a.soldAt));

  async function importSales(file: File) {
    setError("");
    setLoading(true);
    try {
      if (file.size > 1_000_000) throw new Error("Choose a CSV under 1 MB.");
      const lines = parsePosCsv(await file.text(), [...menu.keys()], [...campaigns.keys()]);
      const additions = newSaleLines(state.sales, lines);
      if (additions.length) update(previous => ({ ...previous, sales: [...previous.sales, ...additions] }));
      notify(additions.length ? `Imported ${number(additions.length)} sale lines.` : "These sale lines are already imported.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The file could not be imported.");
    } finally {
      setLoading(false);
    }
  }

  function downloadTemplate() {
    downloadCsv("stocksophie-pos-example.csv", [posColumns,
      ["EX-001", "2026-06-29 18:15", "beef-burger", "Dine-in", 2, 20, 4, "CP-102", "paid"],
      ["EX-002", "2026-06-30 12:30", "rib-eye", "Takeaway", 3, 40, 0, "", "paid"],
      ["EX-003", "2026-06-30 13:30", "rib-eye", "Takeaway", 1, 40, 0, "", "refunded"],
      ["EX-004", "2026-06-30 18:30", "beef-burger", "Dine-in", 1, 20, 2, "CP-102", "cancelled"],
    ]);
  }

  function exportFeatures() {
    downloadFeatures("pos", ["date", "menu_id", "channel", "net_units", "net_sales_usd", "net_discount_usd", "posted_lines",
      "rolling_days", "mean_daily_units", "daily_units_stddev", "week_over_week_unit_change"], salesFeatureRows(daily));
  }

  return <div className={styles.page}>
    <PageHeading title="POS sales" description="Import sale lines and review net sales by day, menu item, and channel."
      actions={<Link className="button" href="/"><ArrowLeft size={17} aria-hidden="true" />Back to Home</Link>} />
    <Panel title="Import POS CSV" actions={<button type="button" className="button" onClick={downloadTemplate}>
      <Download size={16} aria-hidden="true" />Download sample CSV</button>}>
      <div className="panel-form form-stack">
        <Field label="Upload POS CSV" hint="Use a unique ID for each sale or refund line. Enter timestamps in store time and amounts in USD.">
          <input type="file" accept=".csv,text/csv" disabled={loading} onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void importSales(file);
          }} />
        </Field>
        {loading && <p role="status">Reading sale lines…</p>}
        {error && <p className="notice warning" role="alert">{error}</p>}
        <details><summary>Menu and promotion IDs</summary>
          <p className="form-hint">Menu items: {[...menu].map(([id, name]) => `${name} (${id})`).join(" · ")}</p>
          <p className="form-hint">Promotions: {[...campaigns].map(([id, name]) => `${name} (${id})`).join(" · ")}. Leave the promotion ID blank for regular sales.</p>
        </details>
      </div>
    </Panel>
    <Panel title="Daily sales" description={`${number(total(daily.map(row => row.units)))} net units · ${money(total(daily.map(row => row.net)))} net sales`}
      actions={<button type="button" className="button" disabled={!daily.length} onClick={exportFeatures}><Download size={16} aria-hidden="true" />Export POS features</button>}>
      {daily.length ? <TableScroll label="Daily POS sales"><table>
        <thead><tr><th>Date</th><th>Menu item</th><th>Channel</th><th className="numeric">Net units</th><th className="numeric">Net sales</th></tr></thead>
        <tbody>{daily.slice(0, dailyLimit).map(row => <tr key={JSON.stringify([row.date, row.menuId, row.channel])}>
          <td>{dateLabel(row.date, true)}</td><td>{menu.get(row.menuId) ?? row.menuId}</td><td>{row.channel}</td>
          <td className="numeric">{number(row.units)}</td><td className="numeric">{money(row.net)}</td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message="Import a CSV with paid or refunded lines to see daily sales." />}
      {daily.length > dailyLimit && <div className="panel-form"><button className="button" type="button" onClick={() => setDailyLimit(dailyLimit + pageSize)}>Show more daily totals</button></div>}
    </Panel>
    <Panel title="Sale lines" description="Refunds reduce net sales. Voided and cancelled lines stay in the log.">
      {log.length ? <TableScroll label="Imported sale lines"><table>
        <thead><tr><th>ID</th><th>Store time</th><th>Menu item</th><th>Channel</th><th className="numeric">Qty</th><th className="numeric">Unit price</th><th className="numeric">Discount</th><th>Promotion</th><th>Status</th></tr></thead>
        <tbody>{log.slice(0, logLimit).map(line => <tr key={line.id}>
          <td>{line.id}</td><td>{line.soldAt.replace("T", " ")}</td><td>{menu.get(line.menuId) ?? line.menuId}</td><td>{line.channel}</td>
          <td className="numeric">{line.quantity}</td><td className="numeric">{money(line.unitPrice)}</td><td className="numeric">{money(line.discount)}</td>
          <td>{campaigns.get(line.promotionId) ?? (line.promotionId || "—")}</td><td><Badge>{line.status}</Badge></td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message="No POS lines imported yet." />}
      {log.length > logLimit && <div className="panel-form"><button className="button" type="button" onClick={() => setLogLimit(logLimit + pageSize)}>Show more sale lines</button></div>}
    </Panel>
  </div>;
}
