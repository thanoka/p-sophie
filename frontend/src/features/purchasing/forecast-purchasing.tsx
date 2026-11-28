"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChartNoAxesCombined, ClipboardList, FileText, ShoppingCart, Truck } from "lucide-react";
import { Metric, PageHeading, Panel, TableScroll } from "@/components/ui";
import { useLanguage } from "@/lib/language";
import { useSimulationForecast } from "../sophie-ai-experiment/useSimulationForecast";
import { SupplierDirectory, type SupplierWorkspace } from "./suppliers";
import { forecastPurchaseRows } from "./forecast-purchasing-data";
import styles from "./purchasing.module.css";

const storageKey = "stocksophie-forecast-suppliers-v1";
type Directory = { suppliers: SupplierWorkspace["state"]["suppliers"]; assignments: Record<string, string> };
const emptyDirectory: Directory = { suppliers: [], assignments: {} };

export function ForecastPurchasing({ mode }: { mode: "simulation" | "live" }) {
  const { t, formatRange } = useLanguage();
  const simulation = useSimulationForecast();
  const result = mode === "simulation" ? simulation.result : null;
  const rows = forecastPurchaseRows(result);
  const [tab, setTab] = useState("recommendations");
  const [directory, setDirectory] = useState<Directory>(emptyDirectory);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Directory | null;
      if (saved && Array.isArray(saved.suppliers) && saved.assignments && typeof saved.assignments === "object") setDirectory(saved);
    } catch { setNotice("Supplier details could not be restored."); }
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try { localStorage.setItem(storageKey, JSON.stringify(directory)); }
    catch { setNotice("Supplier changes could not be saved. They will be lost on reload."); }
  }, [directory, loaded]);
  const workspace: SupplierWorkspace = {
    state: { suppliers: directory.suppliers, ingredients: rows.map(row => ({ id: row.ingredientSkuId, name: row.ingredientName ?? row.ingredientSkuId, supplier: directory.assignments[row.ingredientSkuId] ?? "Unassigned" })) },
    notify: setNotice,
    update: operation => setDirectory(previous => {
      const next = operation({ suppliers: previous.suppliers, ingredients: rows.map(row => ({ id: row.ingredientSkuId, name: row.ingredientName ?? row.ingredientSkuId, supplier: previous.assignments[row.ingredientSkuId] ?? "Unassigned" })) });
      return { suppliers: next.suppliers, assignments: { ...previous.assignments, ...Object.fromEntries(next.ingredients.map(item => [item.id, item.supplier])) } };
    }),
  };
  const q = (value: number | null) => value === null ? t("Unavailable") : new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
  return <div className={styles.page} data-source-mode={mode}>
    <PageHeading title={t("Orders & Suppliers")} description={t("Plan purchases from your forecast results and manage ingredient suppliers.")} actions={<Link className="button" href="/forecast/"><ChartNoAxesCombined size={16} />{t("Demand forecast")}</Link>} />
    <div className="metrics three">
      <Metric label={t("Purchase needs")} value={result?.advice ? rows.filter(row => (row.shortage.quantity ?? 0) > 0).length : "—"} icon={ShoppingCart}><span>{t("Ingredients with forecast shortages")}</span></Metric>
      <Metric label={t("Active suppliers")} value={directory.suppliers.filter(item => item.active).length} icon={Truck}><span>{t("Suppliers assigned to forecast ingredients")}</span></Metric>
      <Metric label={t("Forecast period")} value={result ? t("{1} weeks", result.forecast.run.horizonWeeks) : "—"} icon={CalendarDays}><span>{t("Same completed run as Demand forecast")}</span></Metric>
    </div>
    <div className={styles.navigation}>
      <div className={`segmented ${styles.sections}`} role="group" aria-label={t("Orders and suppliers sections")}>
        {([{ id: "recommendations", label: "Recommendations", icon: ClipboardList }, { id: "suppliers", label: "Suppliers", icon: Truck }, { id: "documents", label: "Documents", icon: FileText }]).map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={15} />{t(label)}</button>)}
      </div>
      <span className={styles.source}>{mode === "simulation" ? "LightGBM V4 · SIMULATION" : "LIVE · Unavailable"}</span>
    </div>
    {notice && <p role="status">{t(notice)}</p>}
    {result && <div className={styles.period}><span><CalendarDays size={16} />{formatRange(result.forecast.run.firstForecastWeek, result.forecast.run.forecastEndDate)}</span><span>{t("Stock as of {1}", result.forecast.run.dataAsOfDate)}</span></div>}
    {!result && <Panel title={t(simulation.loading && mode === "simulation" ? "Forecast is running" : "No forecast result available")}>
      <p role={simulation.error ? "alert" : "status"}>{mode === "live" ? t("Live forecast is not available yet.") : simulation.error ? t("The forecast run failed. Retry from Demand forecast.") : t("Run the model in Demand forecast to load ingredient purchase needs here.")}</p>
      <Link className="button" href="/forecast/">{t("Demand forecast")}</Link>
    </Panel>}
    {result && tab === "recommendations" && <Panel title={t("Purchase recommendations")} description={t("Ingredient demand and stock from the completed forecast run.")}>
      {result.advice ? <>
        <TableScroll label={t("Forecast ingredient purchase needs")}><table><thead><tr><th>{t("Ingredient")}</th><th>{t("Unit")}</th><th className="numeric">{t("Forecast demand")}</th><th className="numeric">{t("Available stock")}</th><th className="numeric">{t("Shortage")}</th><th className="numeric">{t("Order quantity")}</th><th>{t("Supplier")}</th></tr></thead><tbody>{rows.map(row => <tr key={row.ingredientSkuId}>
          <td><span className="stacked-data"><strong>{row.ingredientName ?? row.ingredientSkuId}</strong><small>{row.ingredientSkuId}</small></span></td><td>{row.baseUnit ?? t("Unavailable")}</td>
          <td className="numeric">{q(row.demand.quantity)}{row.demand.status === "lower_bound" && " +"}</td><td className="numeric">{q(row.availableStock)}</td><td className="numeric">{q(row.shortage.quantity)}{row.shortage.status === "lower_bound" && " +"}</td>
          <td className="numeric">{q(row.orderQuantity)}{row.orderQuantity === null && <small className="stacked-data">{t(row.pendingPurchaseOrder.status === "unknown" ? "Pending orders unknown" : "Purchasing data incomplete")}</small>}</td>
          <td>{directory.assignments[row.ingredientSkuId] && directory.assignments[row.ingredientSkuId] !== "Unassigned" ? directory.assignments[row.ingredientSkuId] : <button className="button compact" type="button" onClick={() => setTab("suppliers")}>{t("Assign supplier")}</button>}</td>
        </tr>)}</tbody></table></TableScroll>
        <p className={styles.footnote}>{t("Demand = forecast × recipe quantities. Shortages compare demand with stock on hand. Order quantities require verified pending orders, pack sizes, and purchasing policies.")}</p>
        {result.advice.warnings.length > 0 && <details><summary>{t("Data quality warnings")} ({result.advice.warnings.length})</summary>{result.advice.warnings.map((warning, index) => <p key={index}>{warning.ingredientSkuId && `${warning.ingredientSkuId}: `}{warning.message}</p>)}</details>}
      </> : <p role="alert">{t("Ingredient advice is unavailable for this run. Check forecast source validation.")} {result.blockers.join(", ")}</p>}
    </Panel>}
    {result && tab === "suppliers" && loaded && <SupplierDirectory workspace={workspace} />}
    {result && tab === "documents" && <Panel title={t("Purchase documents")}><div className={styles.emptyDocuments}><FileText size={26} /><h3>{t("No documents yet")}</h3><p>{t("This forecast source does not yet provide verified pending orders and supplier prices required to prepare purchase documents.")}</p></div></Panel>}
    {result && <footer className="page-footer">{t("Forecast run")}: {result.forecast.run.runId} · {t("Supplier details are saved in this browser.")} · {t("Historical simulation")}</footer>}
  </div>;
}
