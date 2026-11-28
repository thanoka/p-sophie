"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Activity, CalendarDays, ChartNoAxesCombined, ChevronDown, Package, Play, ShoppingCart } from "lucide-react";
import { Empty, Metric, Panel, Select, TableScroll } from "@/components/ui";
import { TrendChart } from "@/components/trend-chart";
import type { DailyForecastResult } from "@/lib/daily-forecast-contract";
import { getLoginPath } from "@/lib/auth";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";
import { useDailyForecast } from "./use-daily-forecast";
import { selectForecastOutputMode } from "./sophie-ai-experiment/forecastOutputSelection";
import styles from "./insights.module.css";
import forecastStyles from "./daily-forecast.module.css";

const horizons = [7, 14, 28, 56];

async function readMenuNames(ids: readonly string[], signal: AbortSignal) {
  const client = getSupabaseClient();
  const names = new Map<string, string>();
  for (let start = 0; start < ids.length; start += 100) {
    const { data, error } = await client.from("Menu").select("SKU_ID, SKU_Name")
      .in("SKU_ID", ids.slice(start, start + 100)).abortSignal(signal);
    if (error) throw error;
    for (const row of data) {
      if (row.SKU_Name?.trim()) names.set(row.SKU_ID, row.SKU_Name.trim());
    }
  }
  return names;
}

export function DailyForecast() {
  const { result, activity, loading, error, run } = useDailyForecast();
  const { t, formatRange, locale } = useLanguage();
  const [requestedHorizon, setRequestedHorizon] = useState<number | null>(null);
  useEffect(() => { selectForecastOutputMode("live"); }, []);

  const horizon = requestedHorizon ?? result?.horizonDays ?? 14;
  const horizonOptions = [...new Set([...horizons, horizon])].sort((a, b) => a - b);
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const totals = useMemo(() => {
    const byDate = new Map<string, number>();
    const byMenu = new Map<string, number>();
    let units = 0;
    for (const { date, menuSkuId, quantity } of result?.predictions ?? []) {
      byDate.set(date, (byDate.get(date) ?? 0) + quantity);
      byMenu.set(menuSkuId, (byMenu.get(menuSkuId) ?? 0) + quantity);
      units += quantity;
    }
    return {
      units,
      daily: [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, main]) => ({ date, main })),
      menus: [...byMenu].map(([id, units]) => ({ id, units })).sort((a, b) => b.units - a.units || a.id.localeCompare(b.id)),
    };
  }, [result]);
  const peak = Math.max(1, ...totals.daily.map(point => point.main));

  return <div className={styles.page} data-source-mode="live">
    <section className={styles.hero} aria-label={t("Forecast summary")}>
      <div className={styles.heroIntro}>
        <h1>{t("Demand forecast")}</h1>
        <p className={forecastStyles.intro}>{t("Plan prep and purchasing around expected demand.")}</p>
        <form className={forecastStyles.controls} onSubmit={event => { event.preventDefault(); void run(horizon); }}>
          <label className={styles.control}>
            <span>{t("Forecast horizon")}</span>
            <Select icon={CalendarDays} disabled={loading} value={horizon} onChange={event => setRequestedHorizon(Number(event.target.value))}>
              {horizonOptions.map(days => <option key={days} value={days}>{t("{1} days", days)}</option>)}
            </Select>
          </label>
          <button type="submit" className="button primary compact" disabled={loading}><Play size={16} aria-hidden="true" />{t("Run forecast")}</button>
          <Link className="button compact" href="/purchasing/?view=forecast"><ShoppingCart size={16} aria-hidden="true" />{t("Purchase recommendations")}</Link>
        </form>
      </div>
      <div className={styles.heroFigure}>
        <div className={styles.figureHeading}>
          <div>
            <span className={styles.figureLabel}>{t("Projected menu units")}</span>
            <strong className={styles.figureValue}>{result ? format.format(totals.units) : "—"}</strong>
          </div>
          <span className={styles.figureIcon}><ChartNoAxesCombined size={19} aria-hidden="true" /></span>
        </div>
        {result ? <>
          <div className={styles.miniBars} aria-hidden="true">
            {totals.daily.map(({ date, main }) => <span key={date} style={{ height: (main / peak * 100) + "%" }} />)}
          </div>
          <div className={styles.figureNote}><CalendarDays size={15} aria-hidden="true" />{formatRange(result.from, result.to)}</div>
        </> : <p className={styles.figureNote} role="status">
          {t(activity === "loading" ? "Loading forecast…" : activity === "running" ? "Waiting for the first result" : "No completed forecast")}
        </p>}
      </div>
    </section>
    {activity === "running" && <div className={forecastStyles.progress}>
      <span role="status">{t("Running forecast…")}</span>
      <div className={forecastStyles.track} role="progressbar" aria-label={t("Forecast progress")} />
    </div>}
    {error && <p className={"notice warning " + forecastStyles.notice} role="alert">
      {error === "AUTHENTICATION_REQUIRED" ? <>{t("Your session has expired.")} <a href={getLoginPath("/forecast/")}>{t("Sign in")}</a></>
        : error === "AUTH_SERVICE_UNAVAILABLE" ? t("Authentication is temporarily unavailable. Try again in a moment.")
        : t("Forecast could not complete") + " · " + error}
      {result && " · " + t("Showing the previous completed run.")}
    </p>}
    {!result && !loading && !error && <Panel title="Ready to forecast" actions={<span className="panel-icon"><Activity size={17} aria-hidden="true" /></span>}>
      <Empty message="Run a forecast using the latest sales recorded in POS." />
    </Panel>}
    {result && <ForecastResults result={result} totals={totals} format={format} />}
  </div>;
}

function ForecastResults({ result, totals, format }: {
  result: DailyForecastResult;
  totals: { units: number; daily: { date: string; main: number }[]; menus: { id: string; units: number }[] };
  format: Intl.NumberFormat;
}) {
  const { t, formatRange, formatDate, locale } = useLanguage();
  const [menu, setMenu] = useState("");
  const [menuNames, setMenuNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [tableOpen, setTableOpen] = useState(false);
  const menuIds = useMemo(() => totals.menus.map(row => row.id), [totals.menus]);

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    void readMenuNames(menuIds, signal).then(names => {
      if (!signal.aborted) setMenuNames(names);
    }).catch(() => {
      // When the catalog is unavailable, the result still contains the original POS SKU IDs.
      if (!controller.signal.aborted) setMenuNames(new Map());
    });
    return () => controller.abort();
  }, [menuIds]);

  const menuName = (id: string) => menuNames.get(id) ?? id;
  const currentMenu = menuIds.includes(menu) ? menu : "";
  const selected = currentMenu ? result.predictions.filter(row => row.menuSkuId === currentMenu) : result.predictions;
  const chart = currentMenu
    ? selected.map(row => ({ date: row.date, main: row.quantity })).sort((a, b) => a.date.localeCompare(b.date))
    : totals.daily;
  const menuOptions = menuIds.slice().sort((a, b) => menuName(a).localeCompare(menuName(b), locale));
  const highest = totals.menus.slice(0, 5);
  const highestValue = Math.max(1, highest[0]?.units ?? 0);
  const dataThrough = formatDate(result.asOfDate, true);
  const warnings = [...new Set(result.warnings)];
  const completed = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok",
  }).format(new Date(result.generatedAt));

  return <>
    <div className="metrics three">
      <Metric label="Menu items covered" value={format.format(result.menuCount)} icon={Package} />
      <Metric label="Average units per day" value={format.format(totals.units / result.horizonDays)} icon={Activity} />
      <Metric label="Sales data through" value={dataThrough} icon={CalendarDays} />
    </div>
    <div className={styles.mainGrid}>
      <Panel title="Daily forecast" description={t("Projected units per day")}
        actions={<div className={forecastStyles.menuFilter}>
          <Select aria-label={t("Menu filter")} value={currentMenu} onChange={event => setMenu(event.target.value)}>
            <option value="">{t("All menu items")}</option>
            {menuOptions.map(id => <option value={id} key={id}>{menuName(id)}</option>)}
          </Select>
        </div>}>
        <div className={forecastStyles.chart}>
          <TrendChart points={chart} label={t("Daily forecast chart")} primary={t("Forecast units")} />
        </div>
      </Panel>
      <Panel title="Highest projected demand" description={t("Top menu items for this forecast")}>
        <ol className={styles.ranking}>
          {highest.map(({ id, units }) => <li key={id}>
            <button type="button" className={styles.rankedItem + " " + forecastStyles.rankButton}
              aria-pressed={currentMenu === id} onClick={() => setMenu(currentMenu === id ? "" : id)}>
              <span className={styles.rankedHeading}>
                <span className={styles.rankedName}>{menuName(id)}</span>
                <span className={styles.rankedUnits}>{t("{1} units", format.format(units))}</span>
              </span>
              <span className={styles.barTrack} aria-hidden="true"><span style={{ width: (units / highestValue * 100) + "%" }} /></span>
            </button>
          </li>)}
        </ol>
      </Panel>
    </div>
    <details className={"panel " + forecastStyles.details} onToggle={event => setTableOpen(event.currentTarget.open)}>
      <summary>
        <span>{t("Forecast table")} <small>{t("{1} rows", format.format(selected.length))}</small></span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      {tableOpen && <TableScroll className={forecastStyles.table} label={t("Daily forecast rows")}>
        <table>
          <thead><tr><th scope="col">{t("Date")}</th><th scope="col">{t("Menu item")}</th><th scope="col">SKU</th><th scope="col" className="numeric">{t("Forecast units")}</th></tr></thead>
          <tbody>{selected.map(row => <tr key={row.date + ":" + row.menuSkuId}>
            <td>{formatDate(row.date)}</td><td>{menuNames.get(row.menuSkuId) ?? "—"}</td><td>{row.menuSkuId}</td>
            <td className="numeric">{format.format(row.quantity)}</td>
          </tr>)}</tbody>
        </table>
      </TableScroll>}
    </details>
    {warnings.length > 0 && <Panel title="Forecast notes">
      <ul className={forecastStyles.notes}>{warnings.map(warning => <li key={warning}>{t(warning)}</li>)}</ul>
    </Panel>}
    <details className={"panel " + forecastStyles.details}>
      <summary><span>{t("Model and run details")}</span><ChevronDown size={16} aria-hidden="true" /></summary>
      <dl className={forecastStyles.modelDetails}>
        <div><dt>{t("Model")}</dt><dd>{result.modelType}</dd></div>
        <div><dt>{t("Completed in Bangkok time")}</dt><dd>{completed}</dd></div>
        <div><dt>{t("Database sales rows")}</dt><dd>{format.format(result.audit.rowsIncluded)}</dd></div>
        <div><dt>{t("Training rows")}</dt><dd>{format.format(result.trainingRows)}</dd></div>
        <div><dt>{t("Validation period")}</dt><dd>{formatRange(result.validation.from, result.validation.through)}</dd></div>
        <div><dt>{t("Mean absolute error")}</dt><dd>{format.format(result.validation.mae)}</dd></div>
        <div><dt>{t("Seasonal baseline error")}</dt><dd>{result.validation.seasonalBaselineMae === null ? "—" : format.format(result.validation.seasonalBaselineMae)}</dd></div>
        <div><dt>{t("Run ID")}</dt><dd>{result.runId}</dd></div>
      </dl>
    </details>
  </>;
}
