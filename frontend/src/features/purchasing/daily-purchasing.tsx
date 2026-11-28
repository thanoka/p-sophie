"use client";
import Link from "next/link";
import { useState } from "react";
import { Metric, PageHeading, Panel, TableScroll } from "@/components/ui";
import { CalendarDays, ShoppingCart, Truck } from "lucide-react";
import { useDailyForecast } from "../use-daily-forecast";
import { useLanguage } from "@/lib/language";
import styles from "./purchasing.module.css";

export function DailyPurchasing() {
  const { result, loading, error } = useDailyForecast();
  const { t, formatRange, locale } = useLanguage();
  const [tab, setTab] = useState("recommendations");
  const ingredients = result?.ingredients ?? [];
  const suppliers = [...new Set(ingredients.flatMap(row => row.supplier ? [row.supplier] : []))].sort();
  const q = (value: number | null) => value === null ? t("Unavailable") : new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
  return <div className={styles.page} data-source-mode="live">
    <PageHeading title={t("Orders & Suppliers")} description={t("Ingredient purchase needs and suppliers from the latest database forecast.")} actions={<>
      <Link className="button" href="/forecast/">{t("Demand forecast")}</Link>
      <Link className="button" href="/purchasing/">{t("Purchase orders")}</Link>
    </>} />
    <div className="metrics three"><Metric label={t("Purchase needs")} value={result ? ingredients.filter(row => (row.shortage ?? 0) > 0).length : "—"} icon={ShoppingCart} /><Metric label={t("Suppliers")} value={suppliers.length} icon={Truck} /><Metric label={t("Forecast period")} value={result ? t("{1} days", result.horizonDays) : "—"} icon={CalendarDays} /></div>
    <div className={styles.navigation}><div className="segmented" role="group" aria-label={t("Orders and suppliers sections")}>{["recommendations", "suppliers", "documents"].map(id => <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{t(id === "recommendations" ? "Recommendations" : id === "suppliers" ? "Suppliers" : "Documents")}</button>)}</div><span className={styles.source}>{t("Database · Same run as Forecast")}</span></div>
    {error && <p role="alert">{error}</p>}
    {!result && <Panel title={t(loading ? "Loading forecast…" : "No forecast result available")}><p>{t("Run Forecast to calculate ingredient needs from your database.")}</p><Link className="button" href="/forecast/">{t("Demand forecast")}</Link></Panel>}
    {result && <><div className={styles.period}><span>{formatRange(result.from, result.to)}</span><span>{t("Stock as of {1}", result.asOfDate)}</span></div>
      {tab === "recommendations" && <Panel title={t("Purchase recommendations")}><TableScroll label={t("Database ingredient purchase needs")}><table><thead><tr><th>{t("Ingredient")}</th><th>{t("Unit")}</th><th className="numeric">{t("Forecast demand")}</th><th className="numeric">{t("Available stock")}</th><th className="numeric">{t("Shortage")}</th><th>{t("Supplier")}</th></tr></thead><tbody>{ingredients.map(row => <tr key={row.id}><td><span className="stacked-data"><strong>{row.name}</strong><small>{row.id}</small></span></td><td>{row.unit || "—"}</td><td className="numeric">{q(row.demand)}</td><td className="numeric">{q(row.stock)}</td><td className="numeric">{q(row.shortage)}</td><td>{row.supplier ?? t("Unassigned")}</td></tr>)}</tbody></table></TableScroll>{!ingredients.length && <p>{t("Ingredient sources are unavailable. Review forecast warnings.")}</p>}<p className={styles.footnote}>{t("Demand = daily forecast × database recipe quantities. Shortages use the exact stock snapshot. Review pending deliveries and supplier pack sizes before ordering.")}</p></Panel>}
      {tab === "suppliers" && <Panel title={t("Supplier directory")} description={t("Supplier assignments from the database ingredient master.")}><TableScroll label={t("Database suppliers")}><table><thead><tr><th>{t("Supplier")}</th><th>{t("Ingredients")}</th></tr></thead><tbody>{suppliers.map(name => <tr key={name}><td>{name}</td><td>{ingredients.filter(row => row.supplier === name).map(row => row.name).join(", ")}</td></tr>)}</tbody></table></TableScroll>{!suppliers.length && <p>{t("No supplier assignments are available from the database.")}</p>}</Panel>}
      {tab === "documents" && <Panel title={t("Purchase documents")}><p>{t("No orders have been issued. Forecast shortages are planning quantities; pending delivery and purchase policy checks are required before issuing an order.")}</p></Panel>}
      {result.warnings.some(message => /Ingredient|Recipes|recipe|snapshot|unit/i.test(message)) && <Panel title={t("Purchase data warnings")}>{result.warnings.filter(message => /Ingredient|Recipes|recipe|snapshot|unit/i.test(message)).map(message => <p key={message}>{message}</p>)}</Panel>}
      <footer className="page-footer">{t("Forecast run")}: {result.runId}</footer>
    </>}
  </div>;
}
