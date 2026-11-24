"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarDays, ChartNoAxesCombined, Download, Package, TrendingUp } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { ChartLegend, TrendChart } from "@/components/trend-chart";
import { Badge, Empty, Metric, Panel, Select, TableScroll } from "@/components/ui";
import { change, downloadCsv, number, percent, total } from "@/lib/demo";
import styles from "@/features/insights.module.css";
import { useLanguage } from "@/lib/language";
import { useSharedAnalysis } from "./sophie-ai-experiment/SharedAnalysisProvider";

export function Forecast() {
  const { formatRange, t } = useLanguage();
  const { state, notify } = useDemo();
  const { horizon, setHorizon, forecast: source, window } = useSharedAnalysis();
  const [category, setCategory] = useState("all");
  const [menuId, setMenuId] = useState("all");
  const posForecast = source.kind === "pos" ? source : null;
  const forecastMenu = state.menu.filter(item => source.items.some(record => record.menuId === item.id));
  const categories = Array.from(new Set(forecastMenu.map(item => item.category))).sort();
  const categoryItems = forecastMenu.filter(item => category === "all" || item.category === category);
  const records = source.items.filter(item => categoryItems.some(menu => menu.id === item.menuId) && (menuId === "all" || item.menuId === menuId));
  const weeks = horizon / 7;
  const boundary = source.dates[5];
  const projectionWindow = formatRange(window.from, window.to);
  const observed = total(records.map(record => total(record.observed.slice(-weeks))));
  const projected = total(records.map(record => total(record.projected.slice(0, weeks))));
  const swing = change(projected, observed);
  const comparison = [{ label: t("Previous period"), units: observed }, { label: t("Projected"), units: projected }];
  const largestTotal = Math.max(1, observed, projected);
  const selection = `${horizon}-${category}-${menuId}`;
  const chart = source.dates.slice(0, 6 + weeks).map((date, index) => {
    const actual = index < 6 ? total(records.map(record => record.observed[index])) : undefined;
    return {
      date, main: actual,
      secondary: index < 5 ? undefined : index === 5 ? actual : total(records.map(record => record.projected[index - 6])),
    };
  }).filter(point => !posForecast || point.date >= posForecast.firstObserved);
  const rows = records.map(record => ({
    item: state.menu.find(item => item.id === record.menuId)!,
    actual: total(record.observed.slice(-weeks)),
    forecast: total(record.projected.slice(0, weeks)),
  })).sort((a, b) => b.forecast - a.forecast);

  function exportForecast() {
    downloadCsv(`stocksophie-forecast-${horizon}-days.csv`, [
      ["Menu item", "Category", "Previous period units", "Projected units"],
      ...rows.map(({ item, actual, forecast }) => [item.name, item.category, actual, forecast]),
    ]);
    notify("Forecast downloaded.");
  }

  return <div className={styles.page}>
    <section className={styles.hero} aria-label={t("Forecast summary")}>
      <div className={styles.heroIntro}>
        <h1>{t("Demand forecast")}</h1>
        <p>{t("Plan prep and purchasing around expected demand.")}</p>
        <div className={styles.heroActions}>
          <span className={styles.interval}><CalendarDays size={16} aria-hidden="true" />{projectionWindow}</span>
          <Link className="button primary compact" href="/forecast/prepare/">{t("Data preparation")}</Link>
          <button className="button compact" type="button" onClick={exportForecast}><Download size={16} aria-hidden="true" />{t("Export forecast")}</button>
          <Link className="button compact" href="/purchasing/?view=recommendations">{t("Orders & Suppliers")}</Link>
        </div>
      </div>
      <div className={styles.heroFigure} key={selection}>
        <div className={styles.figureHeading}>
          <div><span className={styles.figureLabel}>{t("Forecast units")}</span><strong className={styles.figureValue}>{number(projected)}</strong></div>
          <span className={styles.figureIcon}><ChartNoAxesCombined size={19} aria-hidden="true" /></span>
        </div>
        <div className={styles.compareRows}>
          {comparison.map(({ label, units }) => <div className={styles.compareRow} key={label}>
            <span>{label}</span>
            <div className={styles.barTrack} aria-hidden="true"><span style={{ width: `${units / largestTotal * 100}%` }} /></div>
            <strong>{number(units)}</strong>
          </div>)}
        </div>
      </div>
    </section>
    <div className={styles.filterRail}>
      <div className={styles.control}>
        <span>{t("Forecast horizon")}</span>
        <div className="segmented" role="group" aria-label={t("Forecast horizon")}>
          {([7, 14] as const).map(days => <button key={days} type="button" aria-pressed={horizon === days} onClick={() => setHorizon(days)}>{days} {t("days")}</button>)}
        </div>
      </div>
      <label className={styles.control}>
        <span>{t("Category")}</span>
        <Select aria-label={t("Forecast category")} value={category} onChange={event => { setCategory(event.target.value); setMenuId("all"); }}>
          <option value="all">{t("All categories")}</option>{categories.map(value => <option key={value} value={value}>{t(value)}</option>)}
        </Select>
      </label>
      <label className={styles.control}>
        <span>{t("Menu item")}</span>
        <Select aria-label={t("Forecast item")} value={menuId} onChange={event => setMenuId(event.target.value)}>
          <option value="all">{t("All menu items")}</option>{categoryItems.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
      </label>
    </div>
    <div className="metrics three">
      <Metric label={t("Menu items covered")} value={number(rows.length)} icon={ChartNoAxesCombined}><span>{posForecast ? t("With POS history") : t("With sample projections")}</span></Metric>
      <Metric label={t("Previous period units")} value={number(observed)} icon={Package}><span>{t("{1}-day historical comparison", horizon)}</span></Metric>
      <Metric label={t("Projected change")} value={swing === null ? "—" : `${swing > 0 ? "+" : ""}${percent(swing)}`} icon={TrendingUp}><span>{t("Versus the previous {1} days", horizon)}</span></Metric>
    </div>
    <div className={styles.mainGrid}>
      <Panel title={t("Weekly demand")} description={t("Observed and projected units by week ending")}>
        <div className={styles.chartReveal} key={selection}>
          <TrendChart points={chart} label={t("Observed and projected weekly demand")} primary={t("Observed")} secondary={t("Projected")} forecastFrom={boundary} />
        </div>
        <ChartLegend primary={t("Observed")} secondary={t("Projected")} forecast />
      </Panel>
      <Panel title={t("Highest projected demand")} description={t("Top menu items over the next {1} days", horizon)}>
        {rows.length ? <ol className={styles.ranking} key={selection}>
          {rows.slice(0, 3).map(({ item, forecast }) => <li key={item.id}>
            <Link href={`/menu/#menu-${item.id}`} className={styles.rankedItem}>
              <span className={styles.rankedHeading}><span className={styles.rankedName}>{item.name}</span><span className={styles.rankedUnits}>{number(forecast)} {t("units")}</span></span>
              <span className={styles.barTrack} aria-hidden="true"><span style={{ width: `${forecast / Math.max(1, rows[0].forecast) * 100}%` }} /></span>
            </Link>
          </li>)}
        </ol> : <Empty message={t("There are no forecasts for this selection.")} />}
      </Panel>
    </div>
    <Panel title={t("Demand by menu item")} description={t("Projected volume over the next {1} days", horizon)}>
      {rows.length ? <TableScroll label={t("Forecast by menu item table")}><table>
        <thead><tr><th>{t("Menu item")}</th><th>{t("Category")}</th><th className="numeric">{t("Previous units")}</th><th className="numeric">{t("Forecast units")}</th><th className="numeric">{t("Change")}</th></tr></thead>
        <tbody>{rows.map(({ item, actual, forecast }) => {
          const delta = change(forecast, actual) ?? 0;
          return <tr key={item.id}><td><Link className="table-link" href={`/menu/#menu-${item.id}`}>{item.name}</Link></td>
            <td>{t(item.category)}</td><td className="numeric">{number(actual)}</td><td className="numeric">{number(forecast)}</td>
            <td className="numeric"><Badge tone={delta >= 0 ? "green" : "info"}>{delta > 0 ? "+" : ""}{percent(delta)}</Badge></td></tr>;
        })}</tbody>
      </table></TableScroll> : <Empty message={t("There are no forecasts for this selection.")} />}
    </Panel>
    <footer className="page-footer">{posForecast
      ? t("POS forecast uses average daily net units from {1} ({2} calendar days). Days without records count as zero.", formatRange(posForecast.start, posForecast.end), posForecast.days)
      : t("Forecast values are illustrative. Historical fixture weeks end June 30, 2026.")}</footer>
  </div>;
}
