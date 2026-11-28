"use client";
import Link from "next/link";
import { useLanguage } from "@/lib/language";
import { useDailyForecast } from "./use-daily-forecast";
import { classifySophieIntent, type SophieReply } from "./sophie-ai-experiment/sophieMessengerController";
import type { DailyForecastResult } from "@/lib/daily-forecast-contract";

export function handlesDailyQuestion(question: string) {
  return ["forecast", "shortage", "surplus", "reorder", "inventory"].includes(classifySophieIntent(question) ?? "");
}
export function answerDailyQuestion(result: DailyForecastResult | null, question: string): SophieReply {
  const intent = classifySophieIntent(question);
  if (!result) return { intent, available: false, lines: ["No completed database forecast is available. Run Forecast first."] };
  const prefix = `Database daily forecast · ${result.from} – ${result.to} · data through ${result.asOfDate} · run ${result.runId}`;
  const q = (value: number) => new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(value);
  if (intent === "forecast") return { intent, available: true, lines: [prefix, `${result.menuCount} menus · ${result.horizonDays} days · ${q(result.predictions.reduce((sum, row) => sum + row.quantity, 0))} projected menu units.`] };
  const rows = result.ingredients.filter(row => intent === "inventory" ? row.stock !== null : intent === "surplus" ? row.stock !== null && row.demand !== null && row.stock > row.demand : (row.shortage ?? 0) > 0);
  return { intent, available: rows.length > 0, lines: [prefix, ...rows.slice(0, 8).map(row => `${row.name}: ${intent === "inventory" ? q(row.stock!) : intent === "surplus" ? q(row.stock! - row.demand!) : q(row.shortage!)} ${row.unit}${row.supplier ? ` · ${row.supplier}` : ""}`),
    ...(rows.length ? [] : ["No matching verified ingredient quantities are available in this run."]),
    ...(intent === "reorder" || intent === "shortage" ? ["These are on-hand shortages. Review pending deliveries and supplier pack sizes before ordering."] : [])] };
}
export function DailyForecastSummary() {
  const { result, loading, error } = useDailyForecast();
  const { t, formatRange } = useLanguage();
  return <div><h3>{t("Database daily forecast")}</h3>{result ? <>
    <p>{formatRange(result.from, result.to)} · {t("Data through {1}", result.asOfDate)}</p>
    <p>{t("{1} menus · {2} days", result.menuCount, result.horizonDays)}</p>
    <p>{t("Ingredients with shortages")}: {result.ingredients.filter(row => (row.shortage ?? 0) > 0).length}</p>
  </> : <p role="status">{t(loading ? "Loading forecast…" : "No completed database forecast is available. Run Forecast first.")}</p>}
    {error && <p role="alert">{error}</p>}<Link className="button" href="/forecast/">{t("Demand forecast")}</Link>{" "}<Link className="button" href="/purchasing/?view=forecast">{t("Purchase recommendations")}</Link>
  </div>;
}
