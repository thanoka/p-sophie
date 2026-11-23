"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { Send, X } from "lucide-react";
import { NotificationCards, SituationSummary, topicTabs, type Topic } from "./NotificationCards";
import { useSharedAnalysis } from "./SharedAnalysisProvider";
import { useLanguage } from "@/lib/language";
import styles from "./sophie-demo.module.css";
import { AdviceHistoryDemo } from "./AdviceHistoryDemo";
import { adviceCopy, adviceTopicFromText, type AdviceCardKind } from "./adviceMessengerAdapter";
import { loadMessengerAdviceDemo, type AdviceDemoScenario } from "./adviceMessengerDemo";

export function SophieChatDemo({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, language, formatDate } = useLanguage();
  const { analysis, version, horizon, setHorizon, forecast, window, topic, setTopic, decisions, decide } = useSharedAnalysis();
  const forecastLabel = t(forecast.kind === "pos" ? "POS-based forecast" : "Sample forecast");
  const showDate = (date: string) => language === "th" ? formatDate(date, true) : date;
  const [input, setInput] = useState("");
  const [adviceMode, setAdviceMode] = useState<"workspace" | "v4">("workspace");
  const [scenario, setScenario] = useState<AdviceDemoScenario>("complete");
  const [adviceTopic, setAdviceTopic] = useState<AdviceCardKind | "all">("all");
  const adviceSnapshot = useMemo(() => loadMessengerAdviceDemo(scenario, language), [scenario, language]);
  const threadVersion = adviceMode === "v4" ? adviceSnapshot.snapshotKey : version;
  const c = (en: string, th: string) => adviceCopy(language, en, th);
  const [messages, setMessages] = useState<{ version: string; user: string; topic?: Topic; adviceTopic?: AdviceCardKind | "all" }[]>([]);
  const currentMessages = messages.filter(message => message.version === threadVersion);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    function key(event: KeyboardEvent) { if (event.key === "Escape" && !document.querySelector("dialog[open]")) { event.preventDefault(); onClose(); } }
    globalThis.window.addEventListener("keydown", key);
    return () => globalThis.window.removeEventListener("keydown", key);
  }, [open, onClose]);
  useEffect(() => { if (open && scrollRef.current) scrollRef.current.scrollTop = 0; }, [topic, threadVersion, adviceTopic, open]);
  useEffect(() => { if (open && currentMessages.length) logRef.current?.lastElementChild?.scrollIntoView({ block: "nearest" }); }, [messages, open]);

  function send(event: FormEvent) {
    event.preventDefault();
    const text = input.trim();
    if (!text) return;
    if (adviceMode === "v4") {
      const found = adviceTopicFromText(text);
      if (found) setAdviceTopic(found);
      setMessages(previous => [...previous.filter(message => message.version === threadVersion).slice(-5), { version: threadVersion, user: text, adviceTopic: found ?? undefined }]);
      setInput(""); return;
    }
    const found: Topic | undefined = /หมดอายุ|expiry|expire/i.test(text) ? "expiry" : /เมนู|จาน|bom|menu/i.test(text) ? "menus" : /จัดซื้อ|สั่งซื้อ|purchas|order|buy/i.test(text) ? "purchase" : /ขาด|shortage/i.test(text) ? "shortage" : /เหลือ|surplus/i.test(text) ? "surplus" : /สรุป|ภาพรวม|summary/i.test(text) ? "shortage" : undefined;
    if (found) setTopic(found);
    setMessages(previous => [...previous.filter(message => message.version === version).slice(-5), { version, user: text, topic: found }]);
    setInput("");
  }

  if (!open) return null;
  return <section id="sophie-chat-demo" className={styles.chat} role="dialog" aria-modal="false" aria-labelledby="sophie-chat-title">
    <header className={styles.header}>
      <div className={styles.identity}><span className={styles.botIcon}><Image src="/meals/girl.png" alt="" width={26} height={26} unoptimized /></span><div><h2 id="sophie-chat-title">Sophie AI</h2><span><i />{t("Sales and inventory assistant")}</span></div></div>
      <div className={styles.windowActions}><button type="button" onClick={onClose} aria-label={t("Close Sophie AI chat")}><X size={17} /></button></div>
    </header>
    <div className={styles.thread} ref={scrollRef}>
      <div className={styles.topics} role="group" aria-label={c("Advice data source", "แหล่งข้อมูลคำแนะนำ")}>
        <button type="button" aria-pressed={adviceMode === "v4"} onClick={() => setAdviceMode("v4")}>V4 DEMO</button>
        <button type="button" aria-pressed={adviceMode === "workspace"} onClick={() => setAdviceMode("workspace")}>{c("Workspace demo", "ข้อมูล Workspace จำลอง")}</button>
      </div>
      {adviceMode === "v4" ? <>
        <div className={styles.notice}>
          <strong>{c("DEMO — calculated advice from sample Forecast V4", "DEMO — คำแนะนำคำนวณจาก Forecast V4 ตัวอย่าง")}</strong>
          <span>{c("Synthetic fixture, separate from the main Forecast page. No live Supabase data or real orders.", "ใช้ข้อมูลจำลองแยกจากหน้า Forecast หลัก ไม่ใช่ข้อมูล Supabase จริงและไม่สร้างคำสั่งซื้อ")}</span>
          <span>{c("Stock as of", "สต็อก ณ")} {adviceSnapshot.asOfDate} · {adviceSnapshot.periodStart} – {adviceSnapshot.periodEnd}</span>
          <label className={styles.scenario}>{c("Demo scenario", "สถานการณ์จำลอง")}
            <select value={scenario} onChange={event => setScenario(event.target.value as AdviceDemoScenario)}>
              <option value="complete">{c("Complete sample data", "ข้อมูลตัวอย่างครบ")}</option>
              <option value="unknown_po">{c("Pending PO unknown", "ยังไม่ทราบ PO ที่รอรับ")}</option>
              <option value="missing_bom">{c("BOM completeness unknown", "ยังไม่ยืนยันความครบของสูตร")}</option>
              <option value="unit_mismatch">{c("Ingredient unit mismatch", "หน่วยวัตถุดิบไม่ตรง")}</option>
            </select>
          </label>
        </div>
        <div className={styles.topics} role="group" aria-label={c("V4 advice topics", "หัวข้อคำแนะนำ V4")}>
          {(["all", "shortage", "surplus", "reorder", "warning", "data_quality"] as const).map(kind => <button type="button" key={kind} aria-pressed={adviceTopic === kind} onClick={() => setAdviceTopic(kind)}>{({ all: c("All", "ทั้งหมด"), shortage: c("Shortage", "ขาด"), surplus: c("Surplus", "ส่วนเกิน"), reorder: c("Reorder", "เติมสต็อก"), warning: c("Warning", "ข้อควรระวัง"), data_quality: c("Data quality", "คุณภาพข้อมูล") })[kind]}</button>)}
        </div>
        <AdviceHistoryDemo key={adviceSnapshot.snapshotKey} snapshot={adviceSnapshot} topic={adviceTopic} styles={styles} />
      </> : <>
      <div className={styles.notice}><strong>{t("{1} + Inventory + BOM", forecastLabel)}</strong><span>{t("Stock as of {1} · {2} to {3}", showDate(analysis.asOf), showDate(window.from), showDate(window.to))}</span>
        <div className={styles.topics} role="group" aria-label={t("Chat forecast horizon")}>{([7, 14] as const).map(days => <button type="button" key={days} aria-pressed={horizon === days} onClick={() => setHorizon(days)}>{t("{1} days", days)}</button>)}</div>
      </div>
      <SituationSummary analysis={analysis} show={setTopic} />
      <div className={styles.topics} role="group" aria-label={t("Advice topics")}>{topicTabs.map(item => <button type="button" key={item.id} aria-pressed={topic === item.id || (item.id === "shortage" && topic === "purchase")} onClick={() => setTopic(item.id)}>{t(item.label)}</button>)}</div>
      <NotificationCards key={version} analysis={analysis} topic={topic} decisions={decisions} decide={decide} show={setTopic} />
      </>}
      <div className={styles.messages} ref={logRef} role="log" aria-label={t("Chat messages")} aria-live="polite">{currentMessages.map((message, i) => {
        const label = message.topic === "purchase" ? "Purchasing" : topicTabs.find(item => item.id === message.topic)?.label;
        const reply = adviceMode === "v4" ? (message.adviceTopic
          ? c(`Showing the requested DEMO advice cards for ${adviceSnapshot.periodStart} to ${adviceSnapshot.periodEnd}. Expand a card to inspect quantities and limitations.`, `แสดงการ์ด DEMO ตามหัวข้อสำหรับ ${adviceSnapshot.periodStart} ถึง ${adviceSnapshot.periodEnd} แล้ว กดดูรายละเอียดเพื่อตรวจปริมาณและข้อจำกัด`)
          : c("Ask about shortage, surplus, reorder, warnings or data quality. Quantities come only from the calculation; this demo does not generate forecasts or place orders.", "ถามเรื่องขาด ส่วนเกิน สั่งซื้อ คำเตือน หรือคุณภาพข้อมูลได้ ตัวเลขมาจากผลคำนวณเท่านั้น เดโมนี้ไม่สร้าง Forecast หรือคำสั่งซื้อ")) : label
          ? t("Showing {1} in the cards above using the shared {2} for {3} days ({4} to {5}).", t(label), forecastLabel.toLowerCase(), horizon, showDate(window.from), showDate(window.to))
          : t("This demo supports fixed topics. Ask about shortages, surplus, menus, expiry, or purchasing.");
        return <div key={i}><p className={styles.userBubble}>{message.user}</p><p className={styles.bubble}>{t("Sophie AI: ")}{reply}</p></div>;
      })}</div>
      {adviceMode === "workspace" && <details className={styles.assumptions}><summary>{t("Demo limitations")}</summary><p>{t("Analysis uses the shared forecast, saved recipes, and demo inventory as of {1}. Chart filters do not narrow purchasing scope. Expiry during the period is not simulated. Menu plans apply on the snapshot date only. No LLM or real POs.", showDate(analysis.asOf))}</p></details>}
      {adviceMode === "v4" && <details className={styles.assumptions}><summary>{t("Demo limitations")}</summary><p>{c("Synthetic V4 demo only. Missing values remain unknown. Expiry, waste and daily delivery timing are not modeled. No LLM, live data or real PO. Only explicitly saved Demo History is stored locally.", "ข้อมูลจำลอง V4 เท่านั้น ค่าที่ขาดยังเป็น Unknown ไม่จำลองหมดอายุ ของเสีย หรือจังหวะรับสินค้า ไม่มี LLM ข้อมูลจริง หรือ PO จริง เก็บเฉพาะ Demo History ที่กดบันทึกในเครื่อง")}</p></details>}
    </div>
    <form className={styles.composer} onSubmit={send}>
      <label className={styles.inputLabel} htmlFor="sophie-demo-message">{t("Message Sophie AI")}</label>
      <input ref={inputRef} id="sophie-demo-message" value={input} maxLength={300} onChange={event => setInput(event.target.value)} placeholder={t("Ask Sophie AI…")} autoComplete="off" />
      <button type="submit" disabled={!input.trim()} aria-label={t("Send message")}><Send size={18} aria-hidden="true" /></button>
    </form>
    <p className={styles.footnote}>{t("Prototype · Responses do not change Inventory or create real POs.")}</p>
  </section>;
}
