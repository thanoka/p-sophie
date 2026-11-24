"use client";

import Link from "next/link";
import { useState } from "react";
import { Activity, CalendarDays, CircleDollarSign, Download, Package, Percent, Receipt, ShoppingBag, Tag, Timer, Trash2, TrendingDown, TrendingUp, Utensils } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { BreakdownChart } from "@/components/breakdown-chart";
import { ChartLegend, TrendChart } from "@/components/trend-chart";
import { Badge, Empty, Metric, Panel, Select, TableScroll } from "@/components/ui";
import { makeAlerts } from "@/components/workspace";
import { change, demo, downloadCsv, money, number, percent, priceMenu, salesFor, total } from "@/lib/demo";
import { salesByDay, salesHistoryFromPos } from "@/lib/pos";
import styles from "./insights.module.css";
import { useLanguage } from "@/lib/language";

function MetricChange({ current, previous, lowerIsBetter = false }: { current: number; previous: number; lowerIsBetter?: boolean }) {
  const { t } = useLanguage();
  const delta = change(current, previous);
  if (delta === null) return <span>{t("First recorded period")}</span>;
  const Trend = delta >= 0 ? TrendingUp : TrendingDown;
  const tone = delta === 0 ? "" : (delta > 0) !== lowerIsBetter ? "positive" : "negative";
  return <><span className={`metric-delta ${tone}`}><Trend size={14} aria-hidden="true" />{delta > 0 ? "+" : ""}{percent(delta)}</span><span>{t("vs. previous period")}</span></>;
}

export function Overview() {
  const { formatRange, t } = useLanguage();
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
  const alerts = makeAlerts(state, t);
  const review = alerts.find(alert => alert.category === "Review");
  const visibleAlerts = [...alerts.filter(alert => alert.category !== "Review").slice(0, review ? 2 : 3), ...(review ? [review] : [])];
  const rows = (posHistory ? menu.filter(item => unitsByMenu.has(item.id)) : [...menu]).sort((a, b) => b.soldUnits - a.soldUnits).slice(0, 5);
  const byCategory = new Map<string, number>();
  for (const item of menu) {
    if (item.soldUnits !== 0) byCategory.set(item.category, (byCategory.get(item.category) ?? 0) + item.soldUnits);
  }
  const categorySeries = [...byCategory].filter(([, value]) => value > 0).map(([name, value]) => ({ name: t(name), value })).sort((a, b) => b.value - a.value);
  const comparison = compare ? t("Previous period") : undefined;
  const largestSale = Math.max(1, ...report.points.map(point => point.sales));

  function exportSales() {
    downloadCsv(`stocksophie-sales-${days}-days.csv`, [
      [days === 90 ? "Week starting" : "Date", "Net sales USD", "Previous period USD"],
      ...report.points.map(point => [point.date, point.sales, point.comparison]),
    ]);
    notify("Sales report downloaded.");
  }

  return <div className={styles.page}>
    <section className={styles.hero} aria-label={t("Sales overview")}>
      <div className={styles.heroIntro}>
        <h1>{t("Home")}</h1>
        <div className={styles.restaurantIdentity}>
          {state.profile.picture && <img src={state.profile.picture} alt="" width={36} height={36} />}
          <p>{state.profile.store}</p>
        </div>
        <div className={styles.heroActions}>
          <Select aria-label={t("Reporting period")} icon={CalendarDays} value={days} onChange={event => setDays(Number(event.target.value))}>
            <option value={7}>{t("Last 7 days")}</option><option value={30}>{t("Last 30 days")}</option><option value={90}>{t("Last 90 days")}</option>
          </Select>
          <span className={styles.interval}>{formatRange(report.start, report.end)}</span>
          <Link className="button primary compact" href="/pos/"><Receipt size={16} aria-hidden="true" />{t("POS sales")}</Link>
        </div>
      </div>
      <div className={styles.heroFigure} key={days}>
        <div className={styles.figureHeading}>
          <div><span className={styles.figureLabel}>{t("Net sales")}</span><strong className={styles.figureValue}>{money(report.sales, 0)}</strong></div>
          <span className={styles.figureIcon}><CircleDollarSign size={19} aria-hidden="true" /></span>
        </div>
        <div className={styles.miniBars} aria-hidden="true">{report.points.map(point => (
          <span key={point.date} style={{ height: `${Math.max(0, point.sales) / largestSale * 100}%` }} />
        ))}</div>
        <div className={styles.figureNote}><MetricChange current={report.sales} previous={report.priorSales} /></div>
      </div>
    </section>
    <div className="metrics three">
      <Metric label={t("Units sold")} value={number(report.units)} icon={ShoppingBag}><MetricChange current={report.units} previous={report.priorUnits} /></Metric>
      <Metric label={t("Avg. menu margin")} value={percent(average)} icon={Percent}><span>{t("Across")} {menu.length} {t("active menu items")}</span></Metric>
      <Metric label={t("Waste cost")} value={money(report.waste, 0)} icon={Trash2}><MetricChange current={report.waste} previous={report.priorWaste} lowerIsBetter /></Metric>
    </div>
    <div className={styles.mainGrid}>
      <Panel title={t("Sales performance")} description={days === 90 ? t("Weekly net sales") : t("Daily net sales")}
        actions={<div className={styles.chartAction}>
          <button type="button" className={`button compact ${styles.compareButton}`} aria-pressed={compare} onClick={() => setCompare(value => !value)}>{t("Compare periods")}</button>
          <button type="button" className="icon-button outline" aria-label={t("Download sales CSV")} title={t("Download sales CSV")} onClick={exportSales}><Download size={17} aria-hidden="true" /></button>
        </div>}>
        <div className={styles.chartReveal} key={`${days}-${compare}`}>
          <TrendChart points={report.points.map(point => ({ date: point.date, main: point.sales, secondary: point.comparison }))} label={t("Net sales by date")} primary={t("Net sales")} secondary={comparison} currency />
        </div>
        <ChartLegend primary={t("Net sales")} secondary={comparison} />
      </Panel>
      <Panel title={t("Needs attention")} description={t("Expiry, stock, and approvals")} className="attention-panel" actions={<span className="panel-icon"><Activity size={17} /></span>}>
        {visibleAlerts.length ? <ul className="attention-list">{visibleAlerts.map(alert => {
          const Icon = alert.category === "Review" ? Tag : alert.category === "Low stock" ? Package : Timer;
          return <li key={alert.id}><Link href={alert.href}>
            <span className={`alert-icon ${alert.tone}`}><Icon size={17} strokeWidth={1.6} /></span>
            <span className="alert-copy"><strong>{alert.title}</strong><small>{alert.detail}</small></span>
            <Badge tone={alert.tone}>{t(alert.category)}</Badge>
          </Link></li>;
        })}</ul> : <Empty message={t("There are no items requiring attention.")} />}
        <Link href="/inventory/" className="attention-link">{t("View inventory")}</Link>
      </Panel>
    </div>
    <div className={styles.secondaryGrid}>
      <Panel title={t("Sales by category")} description={posHistory ? t("Categories with positive net units in the selected period") : t("Units sold in the latest recorded week")}>
        {categorySeries.length ? <BreakdownChart data={categorySeries} label={t("Units sold by menu category")} series={t("Units sold")} /> : <Empty message={t("No categories with positive net units.")} />}
      </Panel>
      <Panel title={t("Waste cost trend")} description={days === 90 ? t("Weekly cost in the selected period") : t("Daily cost in the selected period")}
        actions={<Link className="button compact" href="/waste/">{t("Waste report")}</Link>}>
        <div className={styles.chartReveal} key={days}>
          <TrendChart points={report.points.map(point => ({ date: point.date, main: point.waste }))} label={t("Waste cost over time")} primary={t("Waste cost")} currency accent="var(--chart-waste)" />
        </div>
      </Panel>
    </div>
    <Panel title={t("Menu performance")} description={posHistory ? t("Top menu items by net units in the selected period") : t("Top-selling items in the latest recorded week")}
      actions={<Link className="button" href="/menu/">{t("View menu")}</Link>}>
      <TableScroll label={t("Menu performance table")}><table>
        <thead><tr><th>{t("Menu item")}</th><th>{t("Category")}</th><th className="numeric">{t("Units sold")}</th><th className="numeric">{t("Menu price")}</th><th className="numeric">{t("Margin")}</th></tr></thead>
        <tbody>{rows.map(item => <tr key={item.id}>
          <td><Link className="table-link" href={`/menu/#menu-${item.id}`}><span className="table-icon"><Utensils size={15} /></span>{item.name}</Link></td>
          <td>{t(item.category)}</td><td className="numeric">{number(item.soldUnits)}</td><td className="numeric">{money(item.price)}</td><td className="numeric"><Badge tone={item.margin >= state.assumptions.minimumPromoMargin ? "green" : "info"}>{percent(item.margin)}</Badge></td>
        </tr>)}</tbody>
      </table></TableScroll>
    </Panel>
    <footer className="page-footer">{posHistory ? t("POS sales · Days without records count as zero · USD") : t("Sample operational data · USD")}</footer>
  </div>;
}
