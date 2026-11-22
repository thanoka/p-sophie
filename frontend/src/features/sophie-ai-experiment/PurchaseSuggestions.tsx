"use client";

import { useLanguage } from "@/lib/language";

import { Panel } from "@/components/ui";
import { useSharedAnalysis } from "./SharedAnalysisProvider";
import { PurchaseEditor } from "./PurchaseWorkflow";
import { useLanguage } from "@/lib/language";
import styles from "./purchase-workflow.module.css";

export function PurchaseSuggestions() {
<<<<<<< HEAD
  const { t, formatDate, formatMessage } = useLanguage();
  const { analysis: a, forecast, horizon, openChat, decisions, decisionReasons } = useSharedAnalysis();
  const forecastLabel = t(forecast.kind === "pos" ? "POS-based forecast" : "Sample forecast");
  return <Panel title={t("Purchase recommendations")} description={t("{1}-day ingredient needs · {2} · Stock as of {3}", horizon, forecastLabel, formatDate(a.asOf, true))} actions={<button type="button" className="button compact" onClick={() => openChat("purchase")}>{t("Ask Sophie AI")}</button>}>
    <PurchaseEditor />
    <div className={styles.explanation}>
      <details><summary>{t("How recommendations are calculated")}</summary><p>{t("Menu forecasts × BOM quantities give total ingredient demand. Usable stock is summed across batches as of {1}. Shortage = period demand − available stock.", formatDate(a.asOf, true))}</p><p>{t("Suggested quantities round up to whole base units and respect the demo minimum order. Edit order quantities as needed; values below the recommendation or minimum are flagged.")}</p></details>
      {decisions.purchase && <p role="status">{t("{1}{2} · Synchronized with chat", decisions.purchase === "accepted" ? t("Demo purchase document issued") : t("Recommendation set rejected"), decisionReasons.purchase ? t(" · Reason: {1}", decisionReasons.purchase) : "")}</p>}
      {!a.completeDemand && <p role="alert">{t("Incomplete BOM/Forecast: demo documents cannot be issued.")}</p>}
      {a.warnings.map((warning, i) => <p key={i}>{formatMessage(warning)}</p>)}
=======
  const { t, formatDate } = useLanguage();
  const { analysis: a, forecast, horizon, openChat, decisions, decisionReasons } = useSharedAnalysis();
  const forecastLabel = forecast.kind === "pos" ? "POS-based forecast" : "Sample forecast";
  return <Panel title={t("Purchase recommendations")} description={t("{1}-day ingredient needs · {2} · Stock as of {3}", horizon, t(forecastLabel), formatDate(a.asOf, true))} actions={<button type="button" className="button compact" onClick={() => openChat("purchase")}>{t("Ask Sophie AI")}</button>}>
    <PurchaseEditor />
    <div className={styles.explanation}>
      <details><summary>{t("How recommendations are calculated")}</summary><p>{t("Menu forecasts × BOM quantities give total ingredient demand. Usable stock is summed across batches as of ")}{a.asOf}{t(". Shortage = period demand − available stock.")}</p><p>{t("Suggested quantities round up to whole base units and respect the demo minimum order. Edit order quantities as needed; values below the recommendation or minimum are flagged.")}</p></details>
      {decisions.purchase && <p role="status">{decisions.purchase === "accepted" ? t("Demo purchase document issued") : t("Recommendation set rejected")}{decisionReasons.purchase ? t(" · Reason: {1}", decisionReasons.purchase) : ""} {t("· Synchronized with chat")}</p>}
      {!a.completeDemand && <p role="alert">{t("Incomplete BOM/Forecast: demo documents cannot be issued.")}</p>}
      {a.warnings.map((warning, i) => <p key={i}>{t(warning)}</p>)}
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
    </div>
  </Panel>;
}
