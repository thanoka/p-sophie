"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, CalendarDays, ChartNoAxesCombined, FlaskConical, Layers, Package, Play } from "lucide-react";
import { useLanguage } from "../../lib/language";
import { Badge, Metric, Panel, Select, TableScroll } from "../../components/ui";
import { ChartLegend, TrendChart } from "../../components/trend-chart";
import { useSimulationForecast } from "./useSimulationForecast";
import { adaptAdviceForMessenger, type AdviceCardKind, type AdviceLocale } from "./adviceMessengerAdapter";
import { AdviceMessengerCards } from "./AdviceMessengerCards";
import { formatSimulationQuantity, simulationForecastView } from "./simulationPresentation";
import type { SimulationResult } from "./referenceSimulation";
import styles from "./simulation-panel.module.css";
import forecastStyles from "../insights.module.css";

export function SimulationResultsView({ result, locale, forecastPage = false }: { result: SimulationResult; locale: AdviceLocale; forecastPage?: boolean }) {
  const [topic, setTopic] = useState<AdviceCardKind | "all">("all");
  const [selectedMenu, setSelectedMenu] = useState("all");
  const c = (en: string, th: string) => locale === "th" ? th : en;
  const q = (value: number | null) => formatSimulationQuantity(value, locale);
  const view = useMemo(() => simulationForecastView(result.forecast, selectedMenu), [result.forecast, selectedMenu]);
  const snapshot = useMemo(() => result.advice ? adaptAdviceForMessenger(result.advice, locale, 2) : null, [result.advice, locale]);
  const labels: Record<AdviceCardKind | "all", string> = { all: c("All advice", "ทั้งหมด"), shortage: c("Shortage", "ขาด"), surplus: c("Surplus", "ส่วนเกิน"), reorder: c("Reorder", "เติมสต็อก"), warning: c("Warnings", "ข้อควรระวัง"), data_quality: c("Data quality", "คุณภาพข้อมูล") };
  return <section className={styles.results} aria-label="Simulation model results" data-source-mode="simulation">
    {forecastPage ? <section className={forecastStyles.hero} aria-label="Simulation forecast summary">
      <div className={forecastStyles.heroIntro}>
        <div className={styles.eyebrow}><Badge tone="info">SIMULATION</Badge><span>Python · LightGBM V4</span><Badge tone="amber">{result.status}</Badge></div>
        <h1>{c("Demand forecast", "พยากรณ์ความต้องการ")}</h1>
        <p>{c("Verified prepared archive · 43 menu SKUs · not Supabase Live", "Prepared Archive ที่ตรวจแล้ว · 43 รหัสเมนู · ไม่ใช่ Supabase Live")}</p>
        <div className={forecastStyles.heroActions}><span className={forecastStyles.interval}><CalendarDays size={16} aria-hidden="true" />{result.forecast.run.firstForecastWeek} – {result.forecast.run.forecastEndDate}</span><Link className="button compact" href="/forecast/prepare/">{c("Data preparation", "เตรียมข้อมูล")}</Link></div>
        <p>As-of: {result.forecast.run.dataAsOfDate} · {result.forecast.forecasts.length} {c("menu/week predictions", "ผลพยากรณ์เมนู/สัปดาห์")}</p>
      </div>
      <div className={forecastStyles.heroFigure}>
        <div className={forecastStyles.figureHeading}><div><span className={forecastStyles.figureLabel}>{c("Projected menu units", "ยอดพยากรณ์เมนู")}</span><strong className={forecastStyles.figureValue}>{q(view.total)}</strong></div><span className={forecastStyles.figureIcon}><ChartNoAxesCombined size={19} aria-hidden="true" /></span></div>
        <p className={forecastStyles.figureNote}>{result.forecast.run.horizonWeeks} {c("weeks", "สัปดาห์")} · {selectedMenu === "all" ? c("All 43 menus", "ครบ 43 เมนู") : selectedMenu}</p>
        <p className={forecastStyles.figureNote}>{c("Sum of selected menu/week forecasts. No comparable observed baseline is supplied.", "รวมค่าพยากรณ์ของเมนู/สัปดาห์ที่เลือก ยังไม่มีฐานยอดจริงที่เทียบกันได้")}</p>
      </div>
    </section> : <header className={styles.summary}>
      <div className={styles.eyebrow}><Badge tone="info">SIMULATION</Badge><span>{c("Original LightGBM V4", "โมเดล LightGBM V4 เดิม")}</span><Badge tone={result.status === "ready" ? "green" : "amber"}>{c("Advice", "คำแนะนำ")}: {result.status}</Badge></div>
      <h3>{view.menus.length} {c("menus", "เมนู")} × {result.forecast.run.horizonWeeks} {c("weeks", "สัปดาห์")}</h3>
      <p>{result.forecast.forecasts.length} {c("model predictions from the verified prepared archive. Historical Simulation only.", "ผลพยากรณ์จาก Prepared Archive ที่ตรวจแล้ว เป็น Simulation เท่านั้น")}</p>
      <p className={styles.meta}><span><CalendarDays size={14} aria-hidden="true" />As-of: {result.forecast.run.dataAsOfDate}</span><span>{result.forecast.run.firstForecastWeek} – {result.forecast.run.forecastEndDate}</span></p>
    </header>}
    <div className={forecastPage ? `metrics three ${styles.forecastMetrics}` : styles.metrics}>
      {!forecastPage && <Metric label={c("Projected menu units", "ยอดพยากรณ์เมนู")} value={q(view.total)} icon={ChartNoAxesCombined}><span>{selectedMenu === "all" ? c("All menus", "ทุกเมนู") : selectedMenu}</span></Metric>}
      <Metric label={c("Menus displayed", "เมนูที่แสดง")} value={selectedMenu === "all" ? view.menus.length : 1} icon={Layers} />
      <Metric label={c("Forecast weeks", "สัปดาห์พยากรณ์")} value={result.forecast.run.horizonWeeks} icon={CalendarDays} />
      <Metric label={c("Ingredients checked", "วัตถุดิบที่ตรวจ")} value={result.advice?.ingredients.length ?? 0} icon={Package} />
    </div>
    <div className={forecastPage ? `${forecastStyles.mainGrid} ${styles.forecastGrid}` : undefined}>
    <Panel title={c("Weekly forecast", "พยากรณ์รายสัปดาห์")} description={c("SIMULATION · menu units by week start · Asia/Bangkok calendar", "SIMULATION · หน่วยเมนูตามวันเริ่มสัปดาห์ · ปฏิทิน Asia/Bangkok")} className={styles.panel}>
      <div className={styles.filterBar}><label className={styles.field}>{c("Menu", "เมนู")}<Select aria-label="Simulation menu filter" value={selectedMenu} onChange={event => setSelectedMenu(event.target.value)}><option value="all">{c("All menus", "ทุกเมนู")} ({view.menus.length})</option>{view.menus.map(id => <option key={id} value={id}>{id}</option>)}</Select></label><span className={styles.selectionNote}>{c("View selection only. Advice still covers all 43 menus.", "เลือกเฉพาะการแสดงผล คำแนะนำยังตรวจครบ 43 เมนู")}</span></div>
      <div className={styles.chart}><TrendChart points={view.points} label="Simulation weekly forecast chart" primary={c("Simulation forecast", "พยากรณ์ Simulation")} accent="var(--accent)" /></div>
      <ChartLegend primary={c("Simulation forecast", "พยากรณ์ Simulation")} />
      <details className={styles.disclosure}><summary>{c("Forecast table", "ตารางพยากรณ์")} ({view.rows.length})</summary><TableScroll label="Simulation forecast rows" className={styles.table}><table><caption>SIMULATION · {selectedMenu === "all" ? c("All menus", "ทุกเมนู") : selectedMenu} · {c("menu units", "หน่วยเมนู")}</caption><thead><tr><th scope="col">SKU</th><th scope="col">{c("Week start", "เริ่มสัปดาห์")}</th><th scope="col">{c("Forecast units", "จำนวนพยากรณ์")}</th></tr></thead><tbody>{view.rows.map(row => <tr key={`${row.menuSkuId}:${row.weekStart}`}><th scope="row">{row.menuSkuId}</th><td>{row.weekStart}</td><td>{q(row.forecastQuantity)}</td></tr>)}</tbody></table></TableScroll></details>
      <p className={styles.caption}>{c("Display rounded to at most 2 decimals. Calculations retain the original values.", "แสดงทศนิยมไม่เกิน 2 ตำแหน่ง การคำนวณยังใช้ค่าเดิม")}</p>
    </Panel>
    {forecastPage && <Panel title={c("Highest projected demand", "เมนูที่คาดว่าจะขายมากที่สุด")} description={`${result.forecast.run.horizonWeeks} ${c("weeks · selected menus", "สัปดาห์ · เมนูที่เลือก")}`}>
      <ol className={forecastStyles.ranking}>{view.ranking.slice(0, 3).map(item => <li key={item.menuSkuId}><div className={forecastStyles.rankedItem}><div className={forecastStyles.rankedHeading}><span className={forecastStyles.rankedName}>{item.menuSkuId}</span><span className={forecastStyles.rankedUnits}>{q(item.quantity)} {c("units", "หน่วย")}</span></div><span className={forecastStyles.barTrack} aria-hidden="true"><span style={{ width: `${item.quantity / Math.max(1, view.ranking[0].quantity) * 100}%` }} /></span></div></li>)}</ol>
      <p className={styles.caption}>{c("Forecast ranking only. Verified menu names/categories and historical best sellers are unavailable for this source.", "เป็นอันดับจากพยากรณ์เท่านั้น แหล่งนี้ยังไม่มีชื่อ/หมวดเมนูและยอดขายจริงที่ตรวจสอบได้")}</p>
    </Panel>}
    </div>
    <Panel title={c("Inventory & advice", "สต็อกและคำแนะนำ")} description={c("Complete forecast scope · nominal Forecast × BOM", "ครบขอบเขตพยากรณ์ · Forecast × BOM ตาม Contract เดิม")} className={styles.panel}>
      <div className={styles.notice} role="note"><AlertTriangle size={17} aria-hidden="true" /><p><strong>{c("Simulation assumptions apply", "ใช้ภายใต้สมมติฐาน Simulation")}</strong>{c("Pending PO is Unknown: exact reorder quantities stay unavailable. Colab advice adds handling loss and a different review window; advice parity with that export is not claimed.", "PO ค้างรับเป็น Unknown จึงยังไม่สรุปยอดสั่งซื้อแน่นอน Colab ใช้ Handling Loss และช่วง Review ต่างกัน จึงไม่อ้างว่าคำแนะนำเท่ากับ Export")}</p></div>
      <p className={styles.caption}>{c("Stock and recipes share the forecast as-of date. No real PO or automatic History entry is created.", "สต็อกและสูตรใช้วันอ้างอิงเดียวกับ Forecast ไม่สร้าง PO จริงหรือบันทึก History อัตโนมัติ")}</p>
      {snapshot ? <><div className={styles.topics} role="group" aria-label="Simulation advice topics">{(["all", "shortage", "surplus", "reorder", "warning", "data_quality"] as const).map(kind => <button type="button" key={kind} aria-pressed={topic === kind} onClick={() => setTopic(kind)}>{labels[kind]}</button>)}</div><AdviceMessengerCards snapshot={snapshot} topic={topic} sourceLabel="SIMULATION" styles={styles} summarizeUnknownPO /></> : <p role="alert">{c("Advice sources failed validation; forecast remains Simulation only.", "ข้อมูลคำแนะนำไม่ผ่านตรวจ ผลพยากรณ์ยังเป็น Simulation เท่านั้น")}</p>}
    </Panel>
    <Panel title={c("Source & validation", "แหล่งข้อมูลและผลตรวจ")} className={styles.panel}>
      <details className={styles.disclosure}><summary>{c("Model, parity and run details", "รายละเอียดโมเดล ผลเทียบ และรอบพยากรณ์")}</summary><p className={styles.identifier}>Run: {result.forecast.run.runId}<br />Model: {result.forecast.run.modelVersion}</p><p>{c("Colab comparison", "ผลเทียบ Colab")}: {result.parity.comparedWeeks} weeks / {result.parity.comparedRows} rows · max error {q(result.parity.maxAbsoluteError)}</p><p>{c("The reference export covers four weeks. Later weeks are recursive local inference, without a Colab parity claim. These results are not Live business forecasts.", "Export อ้างอิงมี 4 สัปดาห์ สัปดาห์ถัดมาเป็น Recursive Inference ในเครื่อง ไม่อ้างผลเทียบ Colab และไม่ใช่พยากรณ์ธุรกิจ Live")}</p></details>
    </Panel>
  </section>;
}

export function SimulationForecastPanel({ forecastPage = false }: { forecastPage?: boolean }) {
  const { language } = useLanguage();
  const { result, loading, error, run, weeks, setWeeks } = useSimulationForecast();
  const c = (en: string, th: string) => language === "th" ? th : en;
  return <section className={styles.root} aria-label="Simulation forecast control">
    {!forecastPage && <header className={styles.intro}><span className={styles.introIcon}><FlaskConical size={23} aria-hidden="true" /></span><div><div className={styles.eyebrow}><Badge tone="info">SIMULATION</Badge><span>Python · LightGBM V4</span></div><h3>{c("Explore the forecast", "สำรวจผลพยากรณ์")}</h3><p>{c("Replay the original model against the verified prepared dataset. Your live workspace stays unchanged.", "จำลองด้วยโมเดลเดิมและ Prepared Dataset ที่ตรวจแล้ว โดยไม่เปลี่ยนข้อมูลธุรกิจจริง")}</p></div></header>}
    <div className={styles.toolbar}><label className={styles.field}>{c("Forecast horizon", "ช่วงพยากรณ์")}<Select aria-label="Simulation horizon" value={weeks} disabled={loading} onChange={event => setWeeks(Number(event.target.value))}>{Array.from({ length: 8 }, (_, i) => <option key={i} value={i + 1}>{i + 1} {c("weeks", "สัปดาห์")}</option>)}</Select></label><button type="button" className={styles.runButton} disabled={loading} onClick={() => void run(weeks)}><Play size={15} aria-hidden="true" />{loading ? c("Running model…", "กำลังรันโมเดล…") : c("Run Simulation", "รัน Simulation")}</button><Link className={styles.openLink} href="/forecast/simulation/" prefetch={false}>{c("Forecast view", "หน้า Forecast")}<ArrowUpRight size={14} aria-hidden="true" /></Link></div>
    {loading && <div className={styles.notice} role="status">{c("Loading the original model and running recursive inference. This may take several minutes.", "กำลังโหลดโมเดลเดิมและรัน Recursive Inference อาจใช้เวลาหลายนาที")}</div>}
    {error && <div className={styles.notice} role="alert"><AlertTriangle size={17} aria-hidden="true" /><p>{error} · {c("No fallback result is shown. Sign in or retry when the local runtime is available.", "ไม่แสดงผลสำรอง กรุณาเข้าสู่ระบบหรือลองอีกครั้งเมื่อ Runtime พร้อม")}</p></div>}
    {result && result.forecast.run.horizonWeeks !== weeks && <p role="status" className={styles.caption}>{c(`Showing the completed ${result.forecast.run.horizonWeeks}-week run. Run Simulation to apply ${weeks} weeks.`, `กำลังแสดงผลรอบ ${result.forecast.run.horizonWeeks} สัปดาห์ กดรัน Simulation เพื่อใช้ ${weeks} สัปดาห์`)}</p>}
    {result && <SimulationResultsView result={result} locale={language} forecastPage={forecastPage} />}
    {!result && !loading && <Panel title={c("Ready for a historical replay", "พร้อมจำลองข้อมูลย้อนหลัง")} description={c("Choose 1–8 weeks, then run Simulation.", "เลือก 1–8 สัปดาห์ แล้วกด Run Simulation")}><p className={styles.caption}>{c("The original model and prepared archive stay on the local server. No Supabase rows are loaded.", "โมเดลและ Prepared Archive อยู่บน Server ในเครื่อง ไม่ดึงแถวข้อมูล Supabase")}</p></Panel>}
  </section>;
}
