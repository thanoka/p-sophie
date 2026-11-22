"use client";

import { Panel } from "@/components/ui";
import { useSharedAnalysis } from "./SharedAnalysisProvider";
import { PurchaseEditor } from "./PurchaseWorkflow";
import { dateLabel } from "@/lib/demo";
import styles from "./purchase-workflow.module.css";

export function PurchaseSuggestions() {
  const { analysis: a, forecast, horizon, openChat, decisions, decisionReasons } = useSharedAnalysis();
  const forecastLabel = forecast.kind === "pos" ? "POS-based forecast" : "Sample forecast";
  return <Panel title="Purchase recommendations" description={`${horizon}-day ingredient needs · ${forecastLabel} · Stock as of ${dateLabel(a.asOf, true)}`} actions={<button type="button" className="button compact" onClick={() => openChat("purchase")}>Ask Sophie AI</button>}>
    <PurchaseEditor />
    <div className={styles.explanation}>
      <details><summary>How recommendations are calculated</summary><p>Menu forecasts × BOM quantities give total ingredient demand. Usable stock is summed across batches as of {a.asOf}. Shortage = period demand − available stock.</p><p>Suggested quantities round up to whole base units and respect the demo minimum order. Edit order quantities as needed; values below the recommendation or minimum are flagged.</p></details>
      {decisions.purchase && <p role="status">{decisions.purchase === "accepted" ? "Demo purchase document issued" : "Recommendation set rejected"}{decisionReasons.purchase ? ` · Reason: ${decisionReasons.purchase}` : ""} · Synchronized with chat</p>}
      {!a.completeDemand && <p role="alert">Incomplete BOM/Forecast: demo documents cannot be issued.</p>}
      {a.warnings.map((warning, i) => <p key={i}>{warning}</p>)}
    </div>
  </Panel>;
}
