"use client";

import { useEffect, useMemo, useReducer, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { Send, X } from "lucide-react";
import { NotificationCards, SituationSummary, topicTabs } from "./NotificationCards";
import { useSharedAnalysis } from "./SharedAnalysisProvider";
import { useLanguage } from "@/lib/language";
import styles from "./sophie-demo.module.css";
import { AdviceHistoryDemo } from "./AdviceHistoryDemo";
import { adviceCopy, type AdviceCardKind } from "./adviceMessengerAdapter";
import { loadMessengerAdviceDemo, type AdviceDemoScenario } from "./adviceMessengerDemo";
import { SophieMessengerTabs } from "./SophieMessengerTabs";
import { SophieForecastOverview } from "./SophieForecastOverview";
import { answerSophieQuestion, initialMessengerState, messengerReducer, messengerSourceGate, suggestedQuestions, type MessengerMode, type VerifiedSalesHistory } from "./sophieMessengerController";
import { buildLiveAssistantRequest, changeAssistantAsOf, defaultAssistantFilters } from "./liveAssistantClient";
import { useLiveAssistantAnswers } from "./useLiveAssistantAnswers";
import { LiveAssistantAnswer } from "./LiveAssistantAnswer";
import { SimulationForecastPanel } from "./SimulationForecastPanel";
import { useSimulationForecast } from "./useSimulationForecast";
import { answerSimulationQuestion } from "./referenceSimulation";
import { useDailyForecast } from "../use-daily-forecast";
import { DailyForecastSummary, handlesDailyQuestion, answerDailyQuestion } from "../daily-forecast-summary";
import { useForecastOutputMode } from "./forecastOutputSelection";

export function SophieChatDemo({ open, onClose, history }: { open: boolean; onClose: () => void; history?: VerifiedSalesHistory }) {
  const { t, language, formatDate } = useLanguage();
  const { analysis, version, horizon, setHorizon, forecast, window, topic, setTopic, decisions, decide } = useSharedAnalysis();
  const forecastLabel = t(forecast.kind === "pos" ? "POS-based forecast" : "Sample forecast");
  const showDate = (date: string) => language === "th" ? formatDate(date, true) : date;
  const [state, dispatch] = useReducer(messengerReducer, initialMessengerState);
  const [sourceMode, setSourceMode] = useForecastOutputMode();
  const [liveFilters, setLiveFilters] = useState(defaultAssistantFilters);
  const [adviceMode, setAdviceMode] = useState<"workspace" | "v4">("workspace");
  const [scenario, setScenario] = useState<AdviceDemoScenario>("complete");
  const [adviceTopic, setAdviceTopic] = useState<AdviceCardKind | "all">("all");
  useEffect(() => { if (sourceMode === "demo") setAdviceMode("workspace"); }, [sourceMode]);
  const simulation = useSimulationForecast();
  const daily = useDailyForecast();
  const sourceGate = messengerSourceGate(sourceMode);
  const adviceSnapshot = useMemo(() => sourceMode === "demo" ? loadMessengerAdviceDemo(scenario, language) : null, [sourceMode, scenario, language]);
  const threadVersion = sourceMode === "simulation" ? JSON.stringify([sourceMode, simulation.result?.forecast.run.runId ?? "not-run"]) : sourceMode === "demo" ? JSON.stringify([sourceMode, adviceMode, adviceMode === "v4" ? adviceSnapshot?.snapshotKey ?? "unavailable" : version]) : JSON.stringify([sourceMode, liveFilters, daily.result?.runId]);
  const c = (en: string, th: string) => adviceCopy(language, en, th);
  const currentMessages = state.threads[threadVersion] ?? [];
  const liveAnswers = useLiveAssistantAnswers(currentMessages, threadVersion, open && sourceMode === "live");
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    document.getElementById(`sophie-tab-${state.tab}`)?.focus();
    function key(event: KeyboardEvent) { if (event.key === "Escape" && !document.querySelector("dialog[open]")) { event.preventDefault(); onClose(); } }
    globalThis.window.addEventListener("keydown", key);
    return () => globalThis.window.removeEventListener("keydown", key);
  }, [open, onClose]);
  useEffect(() => { if (open && scrollRef.current) scrollRef.current.scrollTop = 0; }, [topic, threadVersion, adviceTopic, open]);
  useEffect(() => { if (open && state.tab === "assistant" && currentMessages.length) logRef.current?.lastElementChild?.scrollIntoView({ block: "nearest" }); }, [state.sequence, state.tab, open]);

  function send(event: FormEvent) {
    event.preventDefault();
    ask(state.draft);
  }
  function ask(question: string) { dispatch({ type: "ask", contextKey: threadVersion, question, ...(sourceMode === "live" && !handlesDailyQuestion(question) ? { liveRequest: buildLiveAssistantRequest(question, sourceMode, liveFilters) } : {}) }); }
  function replyFor(question: string) { if (sourceMode === "live") return answerDailyQuestion(daily.result, question); return sourceMode === "simulation" ? answerSimulationQuestion(simulation.result, question, language) : answerSophieQuestion(question, { locale: language, mode: sourceMode, snapshot: adviceMode === "v4" ? adviceSnapshot : null, workspace: adviceMode === "workspace" && sourceMode === "demo" ? analysis : undefined, history }); }
  function showReplyDetails(question: string) {
    const reply = replyFor(question);
    if (reply.adviceTopic) setAdviceTopic(reply.adviceTopic);
    if (reply.workspaceTopic) setTopic(reply.workspaceTopic);
    dispatch({ type: "tab", tab: "forecast" });
    document.getElementById("sophie-tab-forecast")?.focus();
  }

  if (!open) return null;
  return <section id="sophie-chat-demo" className={styles.chat} role="dialog" aria-modal="false" aria-labelledby="sophie-chat-title">
    <header className={styles.header}>
      <div className={styles.identity}><span className={styles.botIcon}><Image src="/meals/girl.png" alt="" width={26} height={26} unoptimized /></span><div><h2 id="sophie-chat-title">Sophie AI</h2><span><i />{t("Sales and inventory assistant")}</span></div></div>
      <div className={styles.windowActions}><button type="button" onClick={onClose} aria-label={t("Close Sophie AI chat")}><X size={17} /></button></div>
    </header>
    <SophieMessengerTabs tab={state.tab} locale={language} onChange={tab => dispatch({ type: "tab", tab })} className={styles.mainTabs} />
    <div className={styles.sourceBar}>
      <span className={styles.sourceBadge} data-source-mode={sourceMode}>{sourceMode === "demo" ? "DEMO" : sourceMode === "simulation" ? "SIMULATION" : "LIVE"}</span>
      <label>{c("Data source", "แหล่งข้อมูล")}<select value={sourceMode} onChange={event => setSourceMode(event.target.value as MessengerMode)}>
        <option value="demo">DEMO</option><option value="simulation">Simulation</option><option value="live">{c("Live — check per question", "Live — ตรวจตามคำถาม")}</option>
      </select></label>
    </div>
    <div className={styles.thread} ref={scrollRef}>
      <div id="sophie-panel-forecast" role="tabpanel" aria-labelledby="sophie-tab-forecast" tabIndex={0} hidden={state.tab !== "forecast"} className={styles.tabPanel}>
      {sourceMode === "live" ? <DailyForecastSummary /> : sourceMode === "simulation" ? <SimulationForecastPanel /> : sourceGate.ready && adviceMode === "v4" && adviceSnapshot ? <>
        <div className={styles.notice}>
          <strong>{c("DEMO — calculated advice from sample Forecast V4", "DEMO — คำแนะนำคำนวณจาก Forecast V4 ตัวอย่าง")}</strong>
          <span>{c("Synthetic fixture, separate from the main Forecast page. No live Supabase data or real orders.", "ใช้ข้อมูลจำลองแยกจากหน้า Forecast หลัก ไม่ใช่ข้อมูล Supabase จริงและไม่สร้างคำสั่งซื้อ")}</span>
          <span>{c("Stock as of", "สต็อก ณ")} {adviceSnapshot.asOfDate} · {adviceSnapshot.periodStart} – {adviceSnapshot.periodEnd}</span>
        </div>
        <SophieForecastOverview snapshot={adviceSnapshot} onTopic={setAdviceTopic} styles={styles} history={history} />
        <div className={styles.topics} role="group" aria-label={c("V4 advice topics", "หัวข้อคำแนะนำ V4")}>
          {(["all", "shortage", "surplus", "reorder", "warning", "data_quality"] as const).map(kind => <button type="button" key={kind} aria-pressed={adviceTopic === kind} onClick={() => setAdviceTopic(kind)}>{({ all: c("All", "ทั้งหมด"), shortage: c("Shortage", "ขาด"), surplus: c("Surplus", "ส่วนเกิน"), reorder: c("Reorder", "เติมสต็อก"), warning: c("Warning", "ข้อควรระวัง"), data_quality: c("Data quality", "คุณภาพข้อมูล") })[kind]}</button>)}
        </div>
        <AdviceHistoryDemo key={adviceSnapshot.snapshotKey} snapshot={adviceSnapshot} topic={adviceTopic} styles={styles} />
      </> : sourceGate.ready && adviceMode === "workspace" ? <>
      <div className={styles.notice}><strong>DEMO · {t("{1} + Inventory + BOM", forecastLabel)}</strong><span>{t("Stock as of {1} · {2} to {3}", showDate(analysis.asOf), showDate(window.from), showDate(window.to))}</span>
        <div className={styles.topics} role="group" aria-label={t("Chat forecast horizon")}>{([7, 14] as const).map(days => <button type="button" key={days} aria-pressed={horizon === days} onClick={() => setHorizon(days)}>{t("{1} days", days)}</button>)}</div>
      </div>
      <SituationSummary analysis={analysis} show={setTopic} />
      <div className={styles.topics} role="group" aria-label={t("Advice topics")}>{topicTabs.map(item => <button type="button" key={item.id} aria-pressed={topic === item.id || (item.id === "shortage" && topic === "purchase")} onClick={() => setTopic(item.id)}>{t(item.label)}</button>)}</div>
      <NotificationCards key={version} analysis={analysis} topic={topic} decisions={decisions} decide={decide} show={setTopic} />
      </> : <p>{c("No verified data is available yet.", "ยังไม่มีข้อมูลที่ตรวจสอบได้")}</p>}
      </div>
      <div id="sophie-panel-assistant" role="tabpanel" aria-labelledby="sophie-tab-assistant" tabIndex={0} hidden={state.tab !== "assistant"} className={styles.tabPanel}>
      <div className={styles.assistantIntro}><h3>{c("Ask Sophie", "ผู้ช่วยถามตอบ")}</h3><p>{c("Ask about the selected source. Answers use existing calculations and verified data only.", "ถามเกี่ยวกับแหล่งข้อมูลที่เลือก คำตอบใช้ผลคำนวณและข้อมูลที่ตรวจสอบได้เท่านั้น")}</p></div>
      {sourceMode === "live" && <>
        <p className={styles.notice}>{c("Stock snapshots are validated on request. Sales, thresholds and event answers depend on confirmed business rules. Live Verified labels apply only to the returned category. Replies stay in memory; Demo History is separate.", "ตรวจ Snapshot เมื่อส่งคำถาม หมวดยอดขาย เกณฑ์สต็อก และกิจกรรมขึ้นกับกฎที่ยืนยันแล้ว ป้าย Live Verified ใช้เฉพาะหมวดในคำตอบ เก็บคำตอบในหน่วยความจำ แยกจาก Demo History")}</p>
        <div className={styles.liveFilters}>
          <label>{c("Snapshot as of", "Snapshot ณ วันที่")}<input type="date" value={liveFilters.asOfDate} onChange={event => { if (event.target.value) setLiveFilters(previous => changeAssistantAsOf(previous, event.target.value)); }} /></label>
          <label>{c("Rank by", "จัดอันดับตาม")}<select value={liveFilters.metric} onChange={event => setLiveFilters(previous => ({ ...previous, metric: event.target.value as "quantity" | "revenue" }))}><option value="quantity">{c("Quantity", "จำนวนขาย")}</option><option value="revenue">{c("Net revenue (requires confirmation)", "รายได้สุทธิ (ต้องยืนยัน)")}</option></select></label>
          <label>{c("Sales from", "ยอดขายตั้งแต่")}<input type="date" value={liveFilters.from} onChange={event => setLiveFilters(previous => ({ ...previous, from: event.target.value }))} /></label>
          <label>{c("Sales through", "ยอดขายถึง")}<input type="date" value={liveFilters.through} onChange={event => setLiveFilters(previous => ({ ...previous, through: event.target.value }))} /></label>
        </div>
        <details className={styles.assumptions}><summary>{c("Comparison period", "ช่วงข้อมูลสำหรับเปรียบเทียบ")}</summary><div className={styles.liveFilters}>
          <label>{c("Compare from", "เปรียบเทียบตั้งแต่")}<input type="date" value={liveFilters.compareFrom} onChange={event => setLiveFilters(previous => ({ ...previous, compareFrom: event.target.value }))} /></label>
          <label>{c("Compare through", "เปรียบเทียบถึง")}<input type="date" value={liveFilters.compareThrough} onChange={event => setLiveFilters(previous => ({ ...previous, compareThrough: event.target.value }))} /></label>
        </div></details>
      </>}
      <div className={styles.suggestedQuestions} role="group" aria-label={c("Suggested questions", "คำถามแนะนำ")}>
        {suggestedQuestions.map(question => <button type="button" key={question.intent} onClick={() => ask(language === "th" ? question.th : question.en)}>{language === "th" ? question.th : question.en}</button>)}
      </div>
      <div className={styles.messages} ref={logRef} role="log" aria-label={t("Chat messages")} aria-live="polite">{currentMessages.map(message => {
        const reply = replyFor(message.user);
        return <div key={message.id}><p className={styles.userBubble}>{message.user}</p><div className={styles.bubble}><strong>Sophie AI</strong>{sourceMode === "live" && !handlesDailyQuestion(message.user) ? <LiveAssistantAnswer result={liveAnswers[`${threadVersion}:${message.id}`]} locale={language} onRetry={() => ask(message.user)} /> : <>{reply.lines.map((line, index) => <p key={index}>{line}</p>)}{(reply.adviceTopic || reply.workspaceTopic) && <button type="button" onClick={() => showReplyDetails(message.user)}>{c("View cards in Forecast", "ดูการ์ดในแท็บพยากรณ์")}</button>}</>}</div></div>;
      })}</div>
      </div>
      {sourceMode === "demo" && <details className={styles.developer}><summary>{c("Test / Developer options", "ตัวเลือกทดสอบ / นักพัฒนา")}</summary>
        <label className={styles.scenario}>{c("Demo dataset", "ชุดข้อมูล Demo")}<select value={adviceMode} onChange={event => setAdviceMode(event.target.value as "workspace" | "v4")}><option value="v4">V4 DEMO</option><option value="workspace">Workspace Demo</option></select></label>
        {adviceMode === "v4" && <label className={styles.scenario}>{c("Demo scenario", "สถานการณ์จำลอง")}<select value={scenario} onChange={event => setScenario(event.target.value as AdviceDemoScenario)}>
          <option value="complete">{c("Complete sample data", "ข้อมูลตัวอย่างครบ")}</option><option value="unknown_po">{c("Pending PO unknown", "ยังไม่ทราบ PO ที่รอรับ")}</option><option value="missing_bom">{c("BOM completeness unknown", "ยังไม่ยืนยันความครบของสูตร")}</option><option value="unit_mismatch">{c("Ingredient unit mismatch", "หน่วยวัตถุดิบไม่ตรง")}</option>
        </select></label>}
        <p>{c("Sample sources stay isolated. No LLM or real purchase order. Only explicitly saved Demo History is kept locally.", "แยกแหล่งข้อมูลจำลองออกจากกัน ไม่มี LLM หรือคำสั่งซื้อจริง เก็บเฉพาะ Demo History ที่กดบันทึกในเครื่อง")}</p>
      </details>}
    </div>
    <form className={styles.composer} onSubmit={send} hidden={state.tab !== "assistant"}>
      <label className={styles.inputLabel} htmlFor="sophie-demo-message">{t("Message Sophie AI")}</label>
      <input ref={inputRef} id="sophie-demo-message" value={state.draft} maxLength={300} onChange={event => dispatch({ type: "draft", value: event.target.value })} placeholder={t("Ask Sophie AI…")} autoComplete="off" />
      <button type="submit" disabled={!state.draft.trim()} aria-label={t("Send message")}><Send size={18} aria-hidden="true" /></button>
    </form>
    <p className={styles.footnote}>{t("Prototype · Responses do not change Inventory or create real POs.")}</p>
  </section>;
}
