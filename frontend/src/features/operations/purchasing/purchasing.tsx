"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, ChartNoAxesCombined, ClipboardList, FileText, ShoppingCart, Truck } from "lucide-react";
import { Metric, PageHeading, Panel, TableScroll } from "@/components/ui";
import { useDemo } from "@/components/demo-provider";
import { PurchaseSuggestions } from "@/features/intelligence/sophie-ai-experiment/PurchaseSuggestions";
import { useSharedAnalysis } from "@/features/intelligence/sophie-ai-experiment/SharedAnalysisProvider";
import { purchaseDocumentKey } from "@/features/intelligence/sophie-ai-experiment/purchaseDraft";
import { money } from "@/lib/demo";
import { OperationsDatabaseLink } from "../database-link";
import { LivePurchasing } from "./live-purchasing";
import { SupplierDirectory } from "./suppliers";
import { useLanguage } from "@/lib/language";
import styles from "./purchasing.module.css";

const sections = [
  { id: "orders", label: "Orders", icon: ShoppingCart },
  { id: "suppliers", label: "Suppliers", icon: Truck },
  { id: "recommendations", label: "Recommendations", icon: ClipboardList },
  { id: "documents", label: "Documents", icon: FileText },
] as const;

type Section = (typeof sections)[number]["id"];

export function Purchasing() {
  const { t } = useLanguage();
  return <div className={styles.page}>
    <PageHeading title="Orders & Suppliers" description="Plan purchases, review orders, and manage your supplier network."
      actions={<>
        <OperationsDatabaseLink section="purchasing" />
        <Link className="button" href="/inventory/#replenishments">{t("Demo replenishments")}</Link>
        <Link className="button" href="/forecast/"><ChartNoAxesCombined size={16} aria-hidden="true" />{t("Demand forecast")}</Link>
      </>} />
    <Suspense><PurchasingSections /></Suspense>
  </div>;
}

function PurchasingSections() {
  const { t, formatRange } = useLanguage();
  const router = useRouter();
  const view = useSearchParams().get("view");
  const tab = sections.find(({ id }) => id === view)?.id ?? "orders";
  const [showDemoSuppliers, setShowDemoSuppliers] = useState(false);
  const { state } = useDemo();
  const { analysis, horizon, setHorizon, window, documents, setViewDocumentKey } = useSharedAnalysis();
  const activeSuppliers = state.suppliers.filter(item => item.active).length;
  function selectSection(section: Section) {
    router.push(section === "orders" ? "/purchasing/" : `/purchasing/?view=${section}`, { scroll: false });
  }

  return <>
    <div className={styles.navigation}>
      <div className={`segmented ${styles.sections}`} role="group" aria-label={t("Orders and suppliers sections")}>{sections.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => selectSection(id)}><Icon size={15} aria-hidden="true" />{t(label)}</button>)}</div>
      {tab === "recommendations" && <span className={styles.source}>{t("Shared with Forecast & Sophie AI")}</span>}
    </div>
    {(tab === "orders" || tab === "suppliers") && <LivePurchasing view={tab} />}
    {tab === "recommendations" && <>
      <div className="metrics three">
        <Metric label="Purchase needs" value={analysis.shortages.length} icon={ShoppingCart}><span>{t("Ingredients at risk over {1} days", horizon)}</span></Metric>
        <Metric label="Active demo suppliers" value={activeSuppliers} icon={Truck}><span>{t("Across {1} suppliers in your directory", state.suppliers.length)}</span></Metric>
        <Metric label="Demo documents" value={documents.length} icon={FileText}><span>{t("Prepared during this session")}</span></Metric>
      </div>
      <div className={styles.period}>
        <span><CalendarDays size={16} aria-hidden="true" />{formatRange(window.from, window.to)}</span>
        <div className="segmented" role="group" aria-label={t("Order planning horizon")}>{([7, 14] as const).map(days => <button key={days} type="button" aria-pressed={horizon === days} onClick={() => setHorizon(days)}>{t("{1} days", days)}</button>)}</div>
      </div>
      <PurchaseSuggestions />
      <div><button type="button" className="button" aria-expanded={showDemoSuppliers} onClick={() => setShowDemoSuppliers(current => !current)}>{t("Demo supplier settings")}</button></div>
      {showDemoSuppliers && <SupplierDirectory />}
    </>}
    {tab === "documents" && <Panel title={t("Purchase documents")} description={t("Demo documents prepared from your selected ingredients and quantities.")}>
      {documents.length ? <TableScroll label={t("Demo purchase documents")}><table><thead><tr><th>{t("Document")}</th><th>{t("Forecast period")}</th><th className="numeric">{t("Items")}</th><th className="numeric">{t("Estimated cost")}</th><th>{t("Actions")}</th></tr></thead><tbody>{documents.map(document => <tr key={document.id}><td><span className="table-link">{document.id}</span></td><td>{formatRange(document.from, document.to)}</td><td className="numeric">{document.lines.length}</td><td className="numeric">{money(document.total)}</td><td><button type="button" className="button compact" onClick={() => setViewDocumentKey(purchaseDocumentKey(document))}>{t("View / download")}</button></td></tr>)}</tbody></table></TableScroll>
        : <div className={styles.emptyDocuments}><span className={styles.emptyIcon}><FileText size={26} aria-hidden="true" /></span><h3>{t("No documents yet")}</h3><p>{t("Select ingredients and review your quantities to prepare a demo purchase document.")}</p><button type="button" className="button" onClick={() => selectSection("recommendations")}>{t("Review recommendations")}</button></div>}
      <p className={styles.footnote}>{t("Demo only · Download documents before reloading to keep a copy. No orders are sent to suppliers.")}</p>
    </Panel>}
  </>;
}
