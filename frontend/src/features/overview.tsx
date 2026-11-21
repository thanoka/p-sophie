"use client";

import Link from "next/link";
import { useState } from "react";
import { Activity, CalendarDays, CircleDollarSign, Download, Package, Percent, Receipt, ShoppingBag, Tag, Timer, Trash2, TrendingDown, TrendingUp, Utensils } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { BreakdownChart } from "@/components/breakdown-chart";
import { ChartLegend, TrendChart } from "@/components/trend-chart";
import { Badge, Empty, Metric, Panel, Select, TableScroll } from "@/components/ui";
import { makeAlerts } from "@/components/workspace";
import { change, demo, downloadCsv, money, number, percent, priceMenu, rangeLabel, salesFor, total } from "@/lib/demo";
import { salesByDay, salesHistoryFromPos } from "@/lib/pos";
import styles from "./insights.module.css";

function MetricChange({ current, previous, lowerIsBetter = false }: { current: number; previous: number; lowerIsBetter?: boolean }) {
  const delta = change(current, previous);
  if (delta === null) return <span>First recorded period</span>;
  const Trend = delta >= 0 ? TrendingUp : TrendingDown;
  const tone = delta === 0 ? "" : (delta > 0) !== lowerIsBetter ? "positive" : "negative";
  return <><span className={`metric-delta ${tone}`}><Trend size={14} aria-hidden="true" />{delta > 0 ? "+" : ""}{percent(delta)}</span><span>vs. previous period</span></>;
}

export function Overview() {
  const { state, notify } = useDemo();
  const [days, setDays] = useState(30);
  const [compare, setCompare] = useState(true);
  const dailySales = salesByDay(state.sales);
  const posHistory = salesHistoryFromPos(dailySales, days * 2);
  const waste = posHistory ? state.waste : state.waste.filter(record => !demo.waste.some(sample => sample.id === record.id));
  const report = salesFor(days, waste, posHistory);
  const unitsByMenu = new Map<string, number>();
  for (const row of dailySales) {
    if (row.date < report.start) break;
    unitsByMenu.set(row.menuId, (unitsByMenu.get(row.menuId) ?? 0) + row.units);
  }
  const menu = state.menu.map(item => ({ ...item, ...priceMenu(item, state.ingredients, state.assumptions),
    soldUnits: posHistory ? unitsByMenu.get(item.id) ?? 0 : item.weeklyUnits,
  }));
  const average = total(menu.map(item => item.margin)) / menu.length;
  const alerts = makeAlerts(state);
  const review = alerts.find(alert => alert.category === "Review");
  const visibleAlerts = [...alerts.filter(alert => alert.category !== "Review").slice(0, review ? 2 : 3), ...(review ? [review] : [])];
  const rows = (posHistory ? menu.filter(item => unitsByMenu.has(item.id)) : [...menu]).sort((a, b) => b.soldUnits - a.soldUnits).slice(0, 5);
  const byCategory = new Map<string, number>();
  for (const item of menu) {
    if (item.soldUnits !== 0) byCategory.set(item.category, (byCategory.get(item.category) ?? 0) + item.soldUnits);
  }
  const categorySeries = [...byCategory].filter(([, value]) => value > 0).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  const comparison = compare ? "Previous period" : undefined;
  const largestSale = Math.max(1, ...report.points.map(point => point.sales));

  function exportSales() {
    downloadCsv(`stocksophie-sales-${days}-days.csv`, [
      [days === 90 ? "Week starting" : "Date", "Net sales USD", "Previous period USD"],
      ...report.points.map(point => [point.date, point.sales, point.comparison]),
    ]);
    notify("Sales report downloaded.");
  }

  return <div className={styles.page}>
    <section className={styles.hero} aria-label="Sales overview">
      <div className={styles.heroIntro}>
        <h1>Home</h1>
        <p>{state.profile.store}</p>
        <div className={styles.heroActions}>
          <Select aria-label="Reporting period" icon={CalendarDays} value={days} onChange={event => setDays(Number(event.target.value))}>
            <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
          </Select>
          <span className={styles.interval}>{rangeLabel(report.start, report.end)}</span>
          <Link className="button primary compact flow-added" href="/pos/"><Receipt size={16} aria-hidden="true" />POS sales</Link>
        </div>
      </div>
      <div className={posHistory ? `${styles.heroFigure} flow-added` : styles.heroFigure} key={days}>
        <div className={styles.figureHeading}>
          <div><span className={styles.figureLabel}>Net sales</span><strong className={styles.figureValue}>{money(report.sales, 0)}</strong></div>
          <span className={styles.figureIcon}><CircleDollarSign size={19} aria-hidden="true" /></span>
        </div>
        <div className={styles.miniBars} aria-hidden="true">{report.points.map(point => (
          <span key={point.date} style={{ height: `${Math.max(0, point.sales) / largestSale * 100}%` }} />
        ))}</div>
        <div className={styles.figureNote}><MetricChange current={report.sales} previous={report.priorSales} /></div>
      </div>
    </section>
    <div className="metrics three">
      <Metric label="Units sold" value={number(report.units)} icon={ShoppingBag}><MetricChange current={report.units} previous={report.priorUnits} /></Metric>
      <Metric label="Avg. menu margin" value={percent(average)} icon={Percent}><span>Across {menu.length} active menu items</span></Metric>
      <Metric label="Waste cost" value={money(report.waste, 0)} icon={Trash2}><MetricChange current={report.waste} previous={report.priorWaste} lowerIsBetter /></Metric>
    </div>
    <div className={styles.mainGrid}>
      <Panel title="Sales performance" description={days === 90 ? "Weekly net sales" : "Daily net sales"}
        actions={<div className={styles.chartAction}>
          <button type="button" className={`button compact ${styles.compareButton}`} aria-pressed={compare} onClick={() => setCompare(value => !value)}>Compare periods</button>
          <button type="button" className="icon-button outline" aria-label="Download sales CSV" title="Download sales CSV" onClick={exportSales}><Download size={17} aria-hidden="true" /></button>
        </div>}>
        <div className={styles.chartReveal} key={`${days}-${compare}`}>
          <TrendChart points={report.points.map(point => ({ date: point.date, main: point.sales, secondary: point.comparison }))} label="Net sales by date" primary="Net sales" secondary={comparison} currency />
        </div>
        <ChartLegend primary="Net sales" secondary={comparison} />
      </Panel>
      <Panel title="Needs attention" description="Expiry, stock, and approvals" className="attention-panel" actions={<span className="panel-icon"><Activity size={17} /></span>}>
        {visibleAlerts.length ? <ul className="attention-list">{visibleAlerts.map(alert => {
          const Icon = alert.category === "Review" ? Tag : alert.category === "Low stock" ? Package : Timer;
          return <li key={alert.id}><Link href={alert.href}>
            <span className={`alert-icon ${alert.tone}`}><Icon size={17} strokeWidth={1.6} /></span>
            <span className="alert-copy"><strong>{alert.title}</strong><small>{alert.detail}</small></span>
            <Badge tone={alert.tone}>{alert.category}</Badge>
          </Link></li>;
        })}</ul> : <Empty message="There are no items requiring attention." />}
        <Link href="/inventory/" className="attention-link">View inventory</Link>
      </Panel>
    </div>
    <div className={styles.secondaryGrid}>
      <Panel title="Sales by category" description={posHistory ? "Categories with positive net units in the selected period" : "Units sold in the latest recorded week"}>
        {categorySeries.length ? <BreakdownChart data={categorySeries} label="Units sold by menu category" series="Units sold" /> : <Empty message="No categories with positive net units." />}
      </Panel>
      <Panel title="Waste cost trend" description={days === 90 ? "Weekly cost in the selected period" : "Daily cost in the selected period"}
        actions={<Link className="button compact" href="/waste/">Waste report</Link>}>
        <div className={styles.chartReveal} key={days}>
          <TrendChart points={report.points.map(point => ({ date: point.date, main: point.waste }))} label="Waste cost over time" primary="Waste cost" currency accent="var(--chart-waste)" />
        </div>
      </Panel>
    </div>
    <Panel title="Menu performance" description={posHistory ? "Top menu items by net units in the selected period" : "Top-selling items in the latest recorded week"}
      actions={<Link className="button" href="/menu/">View menu</Link>}>
      <TableScroll label="Menu performance table"><table>
        <thead><tr><th>Menu item</th><th>Category</th><th className="numeric">Units sold</th><th className="numeric">Menu price</th><th className="numeric">Margin</th></tr></thead>
        <tbody>{rows.map(item => <tr key={item.id}>
          <td><Link className="table-link" href={`/menu/#menu-${item.id}`}><span className="table-icon"><Utensils size={15} /></span>{item.name}</Link></td>
          <td>{item.category}</td><td className="numeric">{number(item.soldUnits)}</td><td className="numeric">{money(item.price)}</td><td className="numeric"><Badge tone={item.margin >= state.assumptions.minimumPromoMargin ? "green" : "info"}>{percent(item.margin)}</Badge></td>
        </tr>)}</tbody>
      </table></TableScroll>
    </Panel>
    <footer className={posHistory ? "page-footer flow-added" : "page-footer"}>{posHistory ? "POS sales · Days without records count as zero · USD" : "Sample operational data · USD"}</footer>
  </div>;
}
