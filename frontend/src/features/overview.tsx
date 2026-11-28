"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Activity, CalendarDays, CircleDollarSign, Download, Package, Percent, Receipt, RefreshCw, ShoppingBag, Tag, Timer, Trash2, TrendingDown, TrendingUp, Utensils } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { BreakdownChart } from "@/components/breakdown-chart";
import { ChartLegend, TrendChart } from "@/components/trend-chart";
import { Badge, Empty, Metric, Panel, Select, TableScroll } from "@/components/ui";
import { addDays, change, daysBetween, downloadCsv, money, number, percent, priceMenu, salesFor, total } from "@/lib/demo";
import { getSupabaseClient } from "@/lib/supabase";
import { loadStockSnapshot, type StockSnapshot } from "./operations/inventory/data";
import { loadWasteReport, type WasteEntry } from "./operations/waste/data";
import { readDashboardSales, type DashboardPeriod, type DashboardSales } from "./overview-data";
import { menuSellingStatus } from "./sales/menu";
import { useSales } from "./sales/sales-provider";
import styles from "./insights.module.css";
import { useLanguage } from "@/lib/language";

type Result<T> = { key: string; data: T } | { key: string; failed: true };
type Alert = { id: string; title: string; detail: string; href: string; category: string; tone: "red" | "info" | "neutral" };

function MetricChange({ current, previous, lowerIsBetter = false }: { current: number; previous: number; lowerIsBetter?: boolean }) {
  const { t } = useLanguage();
  const delta = change(current, previous);
  if (delta === null) return <span>{t("First recorded period")}</span>;
  const Trend = delta >= 0 ? TrendingUp : TrendingDown;
  const tone = delta === 0 ? "" : (delta > 0) !== lowerIsBetter ? "positive" : "negative";
  return <><span className={`metric-delta ${tone}`}><Trend size={14} aria-hidden="true" />{delta > 0 ? "+" : ""}{percent(delta)}</span><span>{t("vs. previous period")}</span></>;
}

export function Overview() {
  const { formatDate, formatRange, t } = useLanguage();
  const { state, bangkokTime, notify } = useSales();
  const { state: { profile } } = useDemo();
  const today = bangkokTime.slice(0, 10);
  const [days, setDays] = useState<DashboardPeriod>(30);
  const [compare, setCompare] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [salesResult, setSales] = useState<Result<DashboardSales>>();
  const [wasteResult, setWaste] = useState<Result<WasteEntry[]>>();
  const [stockResult, setStock] = useState<Result<StockSnapshot | null>>();
  const rangeKey = `${today}/${days}/${refresh}`;
  const stockKey = `${today}/${refresh}`;
  const sales = salesResult?.key === rangeKey ? salesResult : undefined;
  const waste = wasteResult?.key === rangeKey ? wasteResult : undefined;
  const stock = stockResult?.key === stockKey ? stockResult : undefined;
  const salesData = sales && "data" in sales ? sales.data : undefined;
  const wasteData = waste && "data" in waste ? waste.data : undefined;
  const snapshot = stock && "data" in stock ? stock.data : undefined;

  useEffect(() => {
    const request = new AbortController();
    const client = getSupabaseClient();
    void readDashboardSales(client, days, today, request.signal).then(
      data => { if (!request.signal.aborted) setSales({ key: rangeKey, data }); },
      () => { if (!request.signal.aborted) setSales({ key: rangeKey, failed: true }); },
    );
    void loadWasteReport(client, addDays(today, 1 - days * 2), today, request.signal).then(
      data => { if (!request.signal.aborted) setWaste({ key: rangeKey, data }); },
      () => { if (!request.signal.aborted) setWaste({ key: rangeKey, failed: true }); },
    );
    return () => request.abort();
  }, [days, rangeKey, today]);

  useEffect(() => {
    const request = new AbortController();
    void loadStockSnapshot(getSupabaseClient(), today, true, request.signal).then(
      data => { if (!request.signal.aborted) setStock({ key: stockKey, data }); },
      () => { if (!request.signal.aborted) setStock({ key: stockKey, failed: true }); },
    );
    return () => request.abort();
  }, [stockKey, today]);

  const wasteByDate = new Map<string, number>();
  for (const record of wasteData ?? []) wasteByDate.set(record.date, (wasteByDate.get(record.date) ?? 0) + record.cost);
  const history = salesData?.history ?? Array.from({ length: days * 2 }, (_, index) => ({
    date: addDays(today, index + 1 - days * 2), sales: 0, units: 0,
  }));
  const report = salesFor(days, [], history.map(day => ({ ...day, waste: wasteByDate.get(day.date) ?? 0 })));
  const catalog = new Map(state.menu.map(item => [item.id, item]));
  const activeMenu = state.menu.filter(item => menuSellingStatus(item, today) === "Active");
  const average = activeMenu.length
    ? total(activeMenu.map(item => priceMenu(item, state.ingredients, state.assumptions).margin)) / activeMenu.length
    : null;
  const stockAlerts = (snapshot?.items ?? []).flatMap<Alert>(item => {
    const remaining = item.fifoExpiry ? daysBetween(today, item.fifoExpiry) : Infinity;
    const href = `/inventory/#stock-${item.id}`;
    if (item.closing > 0 && item.fifoExpiry && remaining <= 2) return [{
      id: item.id, title: item.name, href, category: remaining < 0 ? "Expired" : "Expiry",
      detail: t("expires {1}", formatDate(item.fifoExpiry)), tone: "red",
    }];
    if (item.closing <= 0) return [{
      id: item.id, title: item.name, href, category: "Low stock",
      detail: t("No stock in the latest snapshot."), tone: "info",
    }];
    return [];
  }).sort((a, b) => Number(a.tone !== "red") - Number(b.tone !== "red"));
  const pending = state.campaigns.find(campaign => campaign.status === "Pending");
  const visibleAlerts: Alert[] = stockAlerts.slice(0, pending ? 2 : 3);
  if (pending) visibleAlerts.push({
    id: pending.id, title: pending.name, category: "Review", detail: t("Not active yet"),
    href: `/promotions/#campaign-${pending.id}`, tone: "neutral",
  });
  const rows = (salesData?.menuUnits ?? []).flatMap(({ menuId, units }) => {
    const item = menuId === null ? undefined : catalog.get(menuId);
    return item && units > 0 ? [{ ...item, ...priceMenu(item, state.ingredients, state.assumptions), soldUnits: units }] : [];
  }).slice(0, 5);
  const byCategory = new Map<string, number>();
  for (const { menuId, units } of salesData?.menuUnits ?? []) {
    const category = (menuId === null ? undefined : catalog.get(menuId)?.category) || "Other";
    byCategory.set(category, (byCategory.get(category) ?? 0) + units);
  }
  const categorySeries = [...byCategory].filter(([, value]) => value > 0).map(([name, value]) => ({ name: t(name), value })).sort((a, b) => b.value - a.value);
  const comparison = compare ? t("Previous period") : undefined;
  const largestSale = Math.max(1, ...report.points.map(point => point.sales));

  function exportSales() {
    downloadCsv(`stocksophie-sales-all-${days}-days.csv`, [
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
          {profile.picture && <img src={profile.picture} alt="" width={36} height={36} />}
          <p>{profile.store}</p>
        </div>
        <div className={styles.heroActions}>
          <Select aria-label={t("Reporting period")} icon={CalendarDays} value={days} onChange={event => setDays(Number(event.target.value) as DashboardPeriod)}>
            <option value={7}>{t("Last 7 days")}</option><option value={30}>{t("Last 30 days")}</option><option value={90}>{t("Last 90 days")}</option>
          </Select>
          <span className={styles.interval}>{formatRange(report.start, report.end)}</span>
          <Link className="button primary compact" href="/pos/"><Receipt size={16} aria-hidden="true" />{t("POS sales")}</Link>
          <button type="button" className="button compact" disabled={!sales || !waste || !stock} onClick={() => setRefresh(value => value + 1)}>
            <RefreshCw size={16} aria-hidden="true" />{t("Refresh")}
          </button>
        </div>
      </div>
      <div className={styles.heroFigure} key={days}>
        <div className={styles.figureHeading}>
          <div><span className={styles.figureLabel}>{t("Net sales")}</span><strong className={styles.figureValue}>{salesData ? money(report.sales) : "—"}</strong></div>
          <span className={styles.figureIcon}><CircleDollarSign size={19} aria-hidden="true" /></span>
        </div>
        {salesData ? <>
          <div className={styles.miniBars} aria-hidden="true">{report.points.map(point => (
            <span key={point.date} style={{ height: `${Math.max(0, point.sales) / largestSale * 100}%` }} />
          ))}</div>
          <div className={styles.figureNote}><MetricChange current={report.sales} previous={report.priorSales} /></div>
        </> : <p className={styles.figureNote} role={sales ? "alert" : "status"}>
          {t(sales ? "Could not load dashboard sales." : "Loading Supabase records…")}
        </p>}
      </div>
    </section>
    <div className="metrics three">
      <Metric label={t("Units sold")} value={salesData ? number(report.units) : "—"} icon={ShoppingBag}>
        {salesData && <MetricChange current={report.units} previous={report.priorUnits} />}
      </Metric>
      <Metric label={t("Avg. menu margin")} value={average === null ? "—" : percent(average)} icon={Percent}>
        <span>{t("Across")} {activeMenu.length} {t("active menu items")}</span>
      </Metric>
      <Metric label={t("Waste cost")} value={wasteData ? money(report.waste) : "—"} icon={Trash2}>
        {wasteData ? <MetricChange current={report.waste} previous={report.priorWaste} lowerIsBetter />
          : <span role={waste ? "alert" : "status"}>{t(waste ? "Could not load dashboard waste." : "Loading Supabase records…")}</span>}
      </Metric>
    </div>
    <div className={styles.mainGrid}>
      <Panel title={t("Sales performance")} description={days === 90 ? t("Weekly net sales") : t("Daily net sales")}
        actions={<div className={styles.chartAction}>
          <button type="button" className={`button compact ${styles.compareButton}`} aria-pressed={compare} onClick={() => setCompare(value => !value)}>{t("Compare periods")}</button>
          <button type="button" className="icon-button outline" aria-label={t("Download sales CSV")} title={t("Download sales CSV")} disabled={!salesData} onClick={exportSales}><Download size={17} aria-hidden="true" /></button>
        </div>}>
        {salesData ? <>
          <div className={styles.chartReveal} key={`${days}/${compare}`}>
            <TrendChart points={report.points.map(point => ({ date: point.date, main: point.sales, secondary: point.comparison }))} label={t("Net sales by date")} primary={t("Net sales")} secondary={comparison} currency />
          </div>
          <ChartLegend primary={t("Net sales")} secondary={comparison} />
        </> : <Empty message={t(sales ? "Could not load dashboard sales." : "Loading Supabase records…")} />}
      </Panel>
      <Panel title={t("Needs attention")} description={snapshot ? t("Supabase stock snapshot · {1}", formatDate(snapshot.date, true)) : t("Expiry, stock, and approvals")} className="attention-panel" actions={<span className="panel-icon"><Activity size={17} /></span>}>
        {visibleAlerts.length ? <ul className="attention-list">{visibleAlerts.map(alert => {
          const Icon = alert.category === "Review" ? Tag : alert.category === "Low stock" ? Package : Timer;
          return <li key={alert.id}><Link href={alert.href}>
            <span className={`alert-icon ${alert.tone}`}><Icon size={17} strokeWidth={1.6} /></span>
            <span className="alert-copy"><strong>{alert.title}</strong><small>{alert.detail}</small></span>
            <Badge tone={alert.tone}>{t(alert.category)}</Badge>
          </Link></li>;
        })}</ul> : snapshot && <Empty message={t("There are no items requiring attention.")} />}
        {snapshot == null && <Empty message={t(!stock ? "Loading stock from Supabase…" :
          "failed" in stock ? "Could not load dashboard stock." : "No stock snapshot is available.")} />}
        <Link href="/inventory/" className="attention-link">{t("View inventory")}</Link>
      </Panel>
    </div>
    <div className={styles.secondaryGrid}>
      <Panel title={t("Sales by category")} description={t("Categories with positive net units in the selected period")}>
        {categorySeries.length ? <BreakdownChart data={categorySeries} label={t("Units sold by menu category")} series={t("Units sold")} /> : <Empty message={t(!salesData ? (sales ? "Could not load dashboard sales." : "Loading Supabase records…") : "No categories with positive net units.")} />}
      </Panel>
      <Panel title={t("Waste cost trend")} description={days === 90 ? t("Weekly cost in the selected period") : t("Daily cost in the selected period")}
        actions={<Link className="button compact" href="/waste/">{t("Waste report")}</Link>}>
        {wasteData ? <div className={styles.chartReveal} key={days}>
          <TrendChart points={report.points.map(point => ({ date: point.date, main: point.waste }))} label={t("Waste cost over time")} primary={t("Waste cost")} currency accent="var(--chart-waste)" />
        </div> : <Empty message={t(waste ? "Could not load dashboard waste." : "Loading Supabase records…")} />}
      </Panel>
    </div>
    <Panel title={t("Menu performance")} description={t("Top menu items by net units in the selected period")}
      actions={<Link className="button" href="/menu/">{t("View menu")}</Link>}>
      {rows.length ? <TableScroll label={t("Menu performance table")}><table>
        <thead><tr><th>{t("Menu item")}</th><th>{t("Category")}</th><th className="numeric">{t("Units sold")}</th><th className="numeric">{t("Menu price")}</th><th className="numeric">{t("Margin")}</th></tr></thead>
        <tbody>{rows.map(item => <tr key={item.id}>
          <td><Link className="table-link" href={`/menu/#menu-${item.id}`}><span className="table-icon"><Utensils size={15} /></span>{item.name}</Link></td>
          <td>{t(item.category)}</td><td className="numeric">{number(item.soldUnits)}</td><td className="numeric">{money(item.price)}</td><td className="numeric"><Badge tone={item.margin >= state.assumptions.minimumPromoMargin ? "green" : "info"}>{percent(item.margin)}</Badge></td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message={t(salesData ? "No menu sales in this period." :
        sales ? "Could not load dashboard sales." : "Loading Supabase records…")} />}
    </Panel>
    <footer className="page-footer">{t("Supabase · Bangkok time · USD")}</footer>
  </div>;
}
