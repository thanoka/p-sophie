"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChartNoAxesCombined, Package, Play } from "lucide-react";
import { Metric, PageHeading, Panel, Select, TableScroll } from "@/components/ui";
import { TrendChart } from "@/components/trend-chart";
import { useLanguage } from "@/lib/language";
import { useDailyForecast } from "./use-daily-forecast";
import { selectForecastOutputMode } from "./sophie-ai-experiment/forecastOutputSelection";
import styles from "./purchasing/purchasing.module.css";

export function DailyForecast() {
  const { result, loading, error, run } = useDailyForecast();
  const { t, formatRange, formatDate, locale } = useLanguage();
  const [horizon, setHorizon] = useState(14);
  const [menu, setMenu] = useState("all");
  useEffect(() => { selectForecastOutputMode("live"); }, []);
  const menus = [...new Set(result?.predictions.map(row => row.menuSkuId) ?? [])].sort();
  const selected = result?.predictions.filter(row => menu === "all" || row.menuSkuId === menu) ?? [];
  const daily = new Map<string, number>();
  selected.forEach(row => daily.set(row.date, (daily.get(row.date) ?? 0) + row.quantity));
  const q = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
  return <div className={styles.page} data-source-mode="live">
    <PageHeading title={t("Demand forecast")} description={t("Daily forecasts trained from your database sales. Data preparation runs on the application server.")} actions={<Link className="button" href="/purchasing/">{t("Orders & Suppliers")}</Link>} />
    <div className={styles.navigation}><div className={styles.period}><label>{t("Forecast horizon")} <Select aria-label={t("Forecast horizon")} disabled={loading} value={horizon} onChange={event => setHorizon(Number(event.target.value))}>{[7, 14, 28, 56].map(days => <option key={days} value={days}>{t("{1} days", days)}</option>)}</Select></label><button type="button" className="button primary" disabled={loading} onClick={() => void run(horizon)}><Play size={16} />{t(loading ? "Running forecast…" : "Forecast")}</button></div><span className={styles.source}>{t("Database · Daily model")}</span></div>
    {loading && <p role="status">{t("Reading database sales, preparing daily data, and training the model on the server. This can take several minutes.")}</p>}
    {error && <p className="notice warning" role="alert">{t("Forecast could not complete")}: {error}{result && ` · ${t("Showing the previous completed run.")}`}</p>}
    {!result && !loading && !error && <Panel title={t("Ready to forecast")}><p>{t("Click Forecast to train the daily model using your latest available database sales.")}</p></Panel>}
    {result && <>
      <div className={styles.period}><span><CalendarDays size={16} />{formatRange(result.from, result.to)}</span><span>{t("Data through {1}", formatDate(result.asOfDate, true))}</span></div>
      <div className="metrics three"><Metric label={t("Projected menu units")} value={q(selected.reduce((sum, row) => sum + row.quantity, 0))} icon={ChartNoAxesCombined} /><Metric label={t("Menus")} value={result.menuCount} icon={Package} /><Metric label={t("Forecast days")} value={result.horizonDays} icon={CalendarDays} /></div>
      <Panel title={t("Daily forecast")} actions={<Select aria-label={t("Menu filter")} value={menu} onChange={event => setMenu(event.target.value)}><option value="all">{t("All menus")}</option>{menus.map(id => <option key={id}>{id}</option>)}</Select>}>
        <TrendChart points={[...daily].map(([date, value]) => ({ date, main: value }))} label={t("Daily forecast chart")} primary={t("Forecast")} accent="var(--accent)" />
        <details><summary>{t("Forecast table")} ({selected.length})</summary><TableScroll label={t("Daily forecast rows")}><table><thead><tr><th>{t("Date")}</th><th>SKU</th><th className="numeric">{t("Forecast units")}</th></tr></thead><tbody>{selected.map(row => <tr key={`${row.date}:${row.menuSkuId}`}><td>{formatDate(row.date)}</td><td>{row.menuSkuId}</td><td className="numeric">{q(row.quantity)}</td></tr>)}</tbody></table></TableScroll></details>
      </Panel>
      <Panel title={t("Model validation")} description={t("Seven-day holdout, evaluated before the final model is fitted to all available sales.")}><p>{formatRange(result.validation.from, result.validation.through)} · {t("Mean absolute error")}: {q(result.validation.mae)} · {t("Seasonal baseline error")}: {result.validation.seasonalBaselineMae === null ? t("Unavailable") : q(result.validation.seasonalBaselineMae)}</p><p>{t("Training rows")}: {result.trainingRows} · {t("Database sales rows")}: {result.audit.rowsIncluded}</p></Panel>
      <Panel title={t("Source & run details")}><p>{result.modelType} · {t("Database")} · {result.runId}</p><p>{t("Completed")}: {new Date(result.generatedAt).toLocaleString(locale, { timeZone: "Asia/Bangkok" })} (Bangkok)</p>{result.warnings.map(warning => <p key={warning}>{t(warning)}</p>)}</Panel>
    </>}
  </div>;
}
