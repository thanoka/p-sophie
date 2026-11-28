"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { CalendarDays, ChartNoAxesCombined, ClipboardList, FileText, ShoppingCart, Truck } from "lucide-react";
import { Metric, PageHeading, Panel, TableScroll } from "@/components/ui";
import { useDemo } from "@/components/demo-provider";
import { PurchaseSuggestions } from "@/features/intelligence/sophie-ai-experiment/PurchaseSuggestions";
import { useSharedAnalysis } from "@/features/intelligence/sophie-ai-experiment/SharedAnalysisProvider";
import { purchaseDocumentKey } from "@/features/intelligence/sophie-ai-experiment/purchaseDraft";
import { DailyPurchasing } from "@/features/purchasing/daily-purchasing";
import { ForecastPurchasing } from "@/features/purchasing/forecast-purchasing";
import { money } from "@/lib/demo";
import { OperationsDatabaseLink } from "../database-link";
import { LiveOperations } from "../live-operations";
import { LivePurchasing } from "./live-purchasing";
import { ReplenishmentPlanner } from "./replenishment-planner";
import { PurchaseLifecycleAvailability } from "./purchase-lifecycle-availability";
import { useLanguage } from "@/lib/language";
import styles from "./purchasing.module.css";

const sections = [
  { id: "recommendations", label: "Recommendations", icon: ClipboardList },
  { id: "suppliers", label: "Suppliers", icon: Truck },
  { id: "documents", label: "Documents", icon: FileText },
  { id: "orders", label: "Purchase orders", icon: ShoppingCart },
] as const;

export function Purchasing() {
  return <Suspense><LivePurchasingWorkspace /></Suspense>;
}
function LivePurchasingWorkspace() {
  const view = useSearchParams().get("view");
  if (view === "forecast") return <DailyPurchasing />;
  if (view === "simulation") return <ForecastPurchasing mode="simulation" />;
  return <LiveOperations initialSection={view === "suppliers" ? "suppliers" : "purchasing"} showSignOut={false} />;
}
/** Isolated legacy fixture view, not mounted by normal operational routes. */
export function WorkspacePurchasingDemo() {
  return <Suspense><PurchasingContent /></Suspense>;
}

function PurchasingContent() {
  const { t, formatRange } = useLanguage();
  const router = useRouter(), query = useSearchParams();
  const tab = sections.find(section => section.id === query.get("view"))?.id ?? "recommendations";
  function setTab(section: (typeof sections)[number]["id"]) {
    router.push(section === "recommendations" ? "/purchasing/" : `/purchasing/?view=${section}`, { scroll: false });
  }
  const { state } = useDemo();
  const { analysis, horizon, setHorizon, window, documents, setViewDocumentKey } = useSharedAnalysis();
  const activeSuppliers = state.suppliers.filter(item => item.active).length;
  return <div className={styles.page}>
    <PageHeading title={t("Orders & Suppliers")} description={t("Plan purchases, review orders, and manage your supplier network.")} actions={<><OperationsDatabaseLink section="purchasing" /><Link className="button" href="/forecast/"><ChartNoAxesCombined size={16} aria-hidden="true" />{t("Demand forecast")}</Link></>} />
    <div className="metrics three" role="group" aria-label={t("Demo summary cards")}>
      <Metric label={t("Purchase needs")} value={analysis.shortages.length} icon={ShoppingCart}><span>{t("Ingredients at risk over {1} days", horizon)}</span></Metric>
      <Metric label={t("Active demo suppliers")} value={activeSuppliers} icon={Truck}><span>{t("Across {1} suppliers in your directory", state.suppliers.length)}</span></Metric>
      <Metric label={t("Demo documents")} value={documents.length} icon={FileText}><span>{t("Prepared during this session")}</span></Metric>
    </div>
    <div className={styles.navigation}>
      <div className={`segmented ${styles.sections}`} role="group" aria-label={t("Orders and suppliers sections")}>{sections.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={15} aria-hidden="true" />{t(label)}</button>)}</div>
      <span className={styles.source}>{tab === "orders" || tab === "suppliers" ? t("Supabase purchasing records - Demo summary cards stay separate.") : <>DEMO - {t("Shared with Forecast & Sophie AI")}</>}</span>
    </div>
    {tab === "recommendations" && <>
      <div className={styles.period}>
        <span><CalendarDays size={16} aria-hidden="true" />{formatRange(window.from, window.to)}</span>
        <div className="segmented" role="group" aria-label={t("Order planning horizon")}>{([7, 14] as const).map(days => <button key={days} type="button" aria-pressed={horizon === days} onClick={() => setHorizon(days)}>{t("{1} days", days)}</button>)}</div>
      </div>
      <PurchaseSuggestions />
      <PurchaseLifecycleAvailability />
      <details id="supabase-purchase-planner" open={query.get("view") === "recommendations"}>
        <summary>{t("Closing stock and manager-reviewed purchase plan")}</summary>
        <ReplenishmentPlanner />
      </details>
    </>}
    {tab === "orders" && <><LivePurchasing view="orders" /><PurchaseLifecycleAvailability /></>}
    {tab === "suppliers" && <LivePurchasing view="suppliers" />}
    {tab === "documents" && <Panel title={t("Purchase documents")} description={t("Demo documents prepared from your selected ingredients and quantities.")}>
      {documents.length ? <TableScroll label={t("Demo purchase documents")}><table><thead><tr><th>{t("Document")}</th><th>{t("Forecast period")}</th><th className="numeric">{t("Items")}</th><th className="numeric">{t("Estimated cost")}</th><th>{t("Actions")}</th></tr></thead><tbody>{documents.map(document => <tr key={document.id}><td><span className="table-link">{document.id}</span></td><td>{formatRange(document.from, document.to)}</td><td className="numeric">{document.lines.length}</td><td className="numeric">{money(document.total)}</td><td><button type="button" className="button compact" onClick={() => setViewDocumentKey(document.id)}>{t("View / download")}</button></td></tr>)}</tbody></table></TableScroll>
        : <div className={styles.emptyDocuments}><span className={styles.emptyIcon}><FileText size={26} aria-hidden="true" /></span><h3>{t("No documents yet")}</h3><p>{t("Select ingredients and review your quantities to prepare a demo purchase document.")}</p><button type="button" className="button" onClick={() => setTab("recommendations")}>{t("Review recommendations")}</button></div>}
      <p className={styles.footnote}>{t("Demo only · Download documents before reloading to keep a copy. No orders are sent to suppliers.")}</p>
    </Panel>}
    <footer className="page-footer">{tab === "orders" || tab === "suppliers" ? t("Supabase purchasing records - Demo summary cards stay separate.") : t("Sample workspace data \u00b7 Supplier details are saved in this browser.")}</footer>
  </div>;
}
