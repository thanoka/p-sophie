"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarDays, ChartNoAxesCombined, ClipboardList, FileText, ShoppingCart, Truck } from "lucide-react";
import { Metric, PageHeading, Panel, TableScroll } from "@/components/ui";
import { useDemo } from "@/components/demo-provider";
import { PurchaseSuggestions } from "@/features/sophie-ai-experiment/PurchaseSuggestions";
import { useSharedAnalysis } from "@/features/sophie-ai-experiment/SharedAnalysisProvider";
import { purchaseDocumentKey } from "@/features/sophie-ai-experiment/purchaseDraft";
import { money, rangeLabel } from "@/lib/demo";
import { SupplierDirectory } from "./suppliers";
import styles from "./purchasing.module.css";

const sections = [
  { id: "recommendations", label: "Recommendations", icon: ClipboardList },
  { id: "suppliers", label: "Suppliers", icon: Truck },
  { id: "documents", label: "Documents", icon: FileText },
] as const;

export function Purchasing() {
  const [tab, setTab] = useState<(typeof sections)[number]["id"]>("recommendations");
  const { state } = useDemo();
  const { analysis, horizon, setHorizon, window, documents, setViewDocumentKey } = useSharedAnalysis();
  const activeSuppliers = state.suppliers.filter(item => item.active).length;
  return <div className={styles.page}>
    <PageHeading title="Orders & Suppliers" description="Plan purchases, review orders, and manage your supplier network." actions={<Link className="button" href="/forecast/"><ChartNoAxesCombined size={16} aria-hidden="true" />Demand forecast</Link>} />
    <div className="metrics three">
      <Metric label="Purchase needs" value={analysis.shortages.length} icon={ShoppingCart}><span>Ingredients at risk over {horizon} days</span></Metric>
      <Metric label="Active suppliers" value={activeSuppliers} icon={Truck}><span>Across {state.suppliers.length} suppliers in your directory</span></Metric>
      <Metric label="Demo documents" value={documents.length} icon={FileText}><span>Prepared during this session</span></Metric>
    </div>
    <div className={styles.navigation}>
      <div className={`segmented ${styles.sections}`} role="group" aria-label="Orders and suppliers sections">{sections.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={15} aria-hidden="true" />{label}</button>)}</div>
      <span className={styles.source}>Shared with Forecast &amp; Sophie AI</span>
    </div>
    {tab === "recommendations" && <>
      <div className={styles.period}>
        <span><CalendarDays size={16} aria-hidden="true" />{rangeLabel(window.from, window.to)}</span>
        <div className="segmented" role="group" aria-label="Order planning horizon">{([7, 14] as const).map(days => <button key={days} type="button" aria-pressed={horizon === days} onClick={() => setHorizon(days)}>{days} days</button>)}</div>
      </div>
      <PurchaseSuggestions />
    </>}
    {tab === "suppliers" && <SupplierDirectory />}
    {tab === "documents" && <Panel title="Purchase documents" description="Demo documents prepared from your selected ingredients and quantities.">
      {documents.length ? <TableScroll label="Demo purchase documents"><table><thead><tr><th>Document</th><th>Forecast period</th><th className="numeric">Items</th><th className="numeric">Estimated cost</th><th>Actions</th></tr></thead><tbody>{documents.map(document => <tr key={document.id}><td><span className="table-link">{document.id}</span></td><td>{rangeLabel(document.from, document.to)}</td><td className="numeric">{document.lines.length}</td><td className="numeric">{money(document.total)}</td><td><button type="button" className="button compact" onClick={() => setViewDocumentKey(purchaseDocumentKey(document))}>View / download</button></td></tr>)}</tbody></table></TableScroll>
        : <div className={styles.emptyDocuments}><span className={styles.emptyIcon}><FileText size={26} aria-hidden="true" /></span><h3>No documents yet</h3><p>Select ingredients and review your quantities to prepare a demo purchase document.</p><button type="button" className="button" onClick={() => setTab("recommendations")}>Review recommendations</button></div>}
      <p className={styles.footnote}>Demo only · Download documents before reloading to keep a copy. No orders are sent to suppliers.</p>
    </Panel>}
    <footer className="page-footer">Sample workspace data · Supplier details are saved in this browser.</footer>
  </div>;
}
