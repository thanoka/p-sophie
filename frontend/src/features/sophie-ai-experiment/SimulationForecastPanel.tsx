"use client";
import { useState } from "react";
import Link from "next/link";
import { useLanguage } from "../../lib/language";
import { useSimulationForecast } from "./useSimulationForecast";
import { adaptAdviceForMessenger, type AdviceCardKind, type AdviceLocale } from "./adviceMessengerAdapter";
import { AdviceMessengerCards } from "./AdviceMessengerCards";
import type { SimulationResult } from "./referenceSimulation";

export function SimulationResultsView({ result, locale }: { result: SimulationResult; locale: AdviceLocale }) {
  const [topic, setTopic] = useState<AdviceCardKind | "all">("all");
  const c = (en: string, th: string) => locale === "th" ? th : en;
  const snapshot = result.advice ? adaptAdviceForMessenger(result.advice, locale) : null;
  return <section aria-label="Simulation model results" data-source-mode="simulation">
    <strong>SIMULATION · Local LightGBM V4 · 43 {c("menus", "เมนู")} × {result.forecast.run.horizonWeeks} {c("weeks", "สัปดาห์")} = {result.forecast.forecasts.length}</strong>
    <p>{c("Historical reference replay. These are actual model predictions, not Live business forecasts.", "จำลองย้อนหลังด้วยผลโมเดลจริง ไม่ใช่พยากรณ์ธุรกิจ Live")}</p>
    <p>As-of: {result.forecast.run.dataAsOfDate} · {result.forecast.run.firstForecastWeek} – {result.forecast.run.forecastEndDate}</p>
    <p>Run: {result.forecast.run.runId}</p>
    <details><summary>{c("Model / parity / limitations", "โมเดล / ผลเทียบ / ข้อจำกัด")}</summary>
      <p>Model: {result.forecast.run.modelVersion}</p>
      <p>{c("Colab comparison", "ผลเทียบ Colab")}: {result.parity.comparedWeeks} weeks / {result.parity.comparedRows} rows · max error {result.parity.maxAbsoluteError}</p>
      <p>{c("The Colab export covers four weeks only. Later weeks are recursive local inference, not a claimed Colab parity result.", "Colab Export มี 4 สัปดาห์เท่านั้น สัปดาห์ถัดมาเป็น Recursive Inference ในเครื่อง ไม่อ้างว่าผ่านเทียบ Colab")}</p>
      <p>{c("Inventory and recipes come from the verified prepared archive at the same as-of date. Pending POs remain Unknown; no exact reorder or real purchase order is created. No History is saved automatically.", "สต็อกและสูตรมาจาก Prepared Archive ที่ตรวจแล้ว ณวันเดียวกัน PO ค้างรับยังเป็น Unknown ไม่สรุปยอดสั่งซื้อแน่นอน ไม่สร้าง PO จริง และไม่บันทึก History อัตโนมัติ")}</p>
    </details>
    <details><summary>{c("Forecast table", "ตารางพยากรณ์")} ({result.forecast.forecasts.length})</summary>
      <div style={{ overflow: "auto", maxHeight: 360 }}><table><caption>SIMULATION · {c("Menu units", "หน่วยเมนู")}</caption><thead><tr><th>SKU</th><th>{c("Week", "สัปดาห์")}</th><th>{c("Forecast", "พยากรณ์")}</th></tr></thead><tbody>{result.forecast.forecasts.map(row => <tr key={`${row.menuSkuId}:${row.weekStart}`}><th scope="row">{row.menuSkuId}</th><td>{row.weekStart}</td><td>{row.forecastQuantity}</td></tr>)}</tbody></table></div>
    </details>
    <p role="status">{c("Advice status", "สถานะคำแนะนำ")}: {result.status} · {result.advice?.ingredients.length ?? 0} {c("ingredients checked", "วัตถุดิบที่ตรวจ")}</p>
    <p role="note">{c("Advice basis: nominal Forecast × BOM. The Colab advice export adds handling loss and uses a different review window; these advice totals are not claimed to match it.", "คำแนะนำใช้ Forecast × BOM ตาม Contract เดิม ไม่รวม Handling Loss และช่วง Review แบบ Colab จึงไม่อ้างว่าคำแนะนำเท่ากับ Colab Export")}</p>
    {snapshot ? <><div role="group" aria-label="Simulation advice topics">{(["all", "shortage", "surplus", "reorder", "warning", "data_quality"] as const).map(kind => <button type="button" key={kind} aria-pressed={topic === kind} onClick={() => setTopic(kind)}>{kind}</button>)}</div><AdviceMessengerCards snapshot={snapshot} topic={topic} sourceLabel="SIMULATION" /></> : <p role="alert">{c("Advice sources failed validation; forecast remains Simulation only.", "ข้อมูลคำแนะนำไม่ผ่านตรวจ ผลพยากรณ์ยังเป็น Simulation เท่านั้น")}</p>}
  </section>;
}

export function SimulationForecastPanel() {
  const { language } = useLanguage();
  const { result, loading, error, run } = useSimulationForecast();
  const [weeks, setWeeks] = useState(8);
  const c = (en: string, th: string) => language === "th" ? th : en;
  return <section aria-label="Simulation forecast control" style={{ padding: 12, minWidth: 0 }}>
    <h3>SIMULATION · LightGBM V4</h3>
    <p><Link href="/forecast/simulation/" prefetch={false}>{c("Open Forecast Simulation", "เปิดหน้า Forecast Simulation")}</Link></p>
    <label>{c("Forecast weeks", "จำนวนสัปดาห์")} <select aria-label="Simulation horizon" value={weeks} disabled={loading} onChange={event => setWeeks(Number(event.target.value))}>{Array.from({ length: 8 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>{" "}
    <button type="button" disabled={loading} onClick={() => void run(weeks)}>{loading ? c("Running model…", "กำลังรันโมเดล…") : c("Run Simulation", "รัน Simulation")}</button>
    {loading && <p role="status">{c("Loading the original model and running recursive inference. This may take several minutes.", "กำลังโหลดโมเดลเดิมและรัน Recursive Inference อาจใช้เวลาหลายนาที")}</p>}
    {error && <p role="alert">{error} · {c("No fallback result is shown. Sign in or retry when the local runtime is available.", "ไม่แสดงผลสำรอง กรุณาเข้าสู่ระบบหรือลองอีกครั้งเมื่อ Runtime พร้อม")}</p>}
    {result && <SimulationResultsView result={result} locale={language} />}
    {!result && !loading && <p>{c("Select Run Simulation to use the hash-verified prepared dataset. No Supabase data is loaded.", "กด Run Simulation เพื่อใช้ Prepared Dataset ที่ตรวจ Hash แล้ว ไม่ดึงข้อมูล Supabase")}</p>}
  </section>;
}
