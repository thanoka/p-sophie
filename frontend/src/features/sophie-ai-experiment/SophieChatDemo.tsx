"use client";

import { useLanguage } from "@/lib/language";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { Send, X } from "lucide-react";
import { NotificationCards, SituationSummary, topicTabs, type Topic } from "./NotificationCards";
import { useSharedAnalysis } from "./SharedAnalysisProvider";
import { useLanguage } from "@/lib/language";
import styles from "./sophie-demo.module.css";

export function SophieChatDemo({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, language, formatDate } = useLanguage();
  const { analysis, version, horizon, setHorizon, forecast, window, topic, setTopic, decisions, decide } = useSharedAnalysis();
  const forecastLabel = t(forecast.kind === "pos" ? "POS-based forecast" : "Sample forecast");
  const showDate = (date: string) => language === "th" ? formatDate(date, true) : date;
  const [input, setInput] = useState("");
<<<<<<< HEAD
  const [messages, setMessages] = useState<{ version: string; user: string; topic?: Topic }[]>([]);
=======
  const [messages, setMessages] = useState<{ version: string; user: string; reply: Topic | null }[]>([]);
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
  const currentMessages = messages.filter(message => message.version === version);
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
  useEffect(() => { if (open && scrollRef.current) scrollRef.current.scrollTop = 0; }, [topic, version, open]);
  useEffect(() => { if (open && currentMessages.length) logRef.current?.lastElementChild?.scrollIntoView({ block: "nearest" }); }, [messages, open]);

  function send(event: FormEvent) {
    event.preventDefault();
    const text = input.trim();
    if (!text) return;
    const found: Topic | undefined = /หมดอายุ|expiry|expire/i.test(text) ? "expiry" : /เมนู|จาน|bom|menu/i.test(text) ? "menus" : /จัดซื้อ|สั่งซื้อ|purchas|order|buy/i.test(text) ? "purchase" : /ขาด|shortage/i.test(text) ? "shortage" : /เหลือ|surplus/i.test(text) ? "surplus" : /สรุป|ภาพรวม|summary/i.test(text) ? "shortage" : undefined;
    if (found) setTopic(found);
<<<<<<< HEAD
    setMessages(previous => [...previous.filter(message => message.version === version).slice(-5), { version, user: text, topic: found }]);
=======
    setMessages(previous => [...previous.filter(message => message.version === version).slice(-5), { version, user: text, reply: found ?? null }]);
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
    setInput("");
  }

  if (!open) return null;
<<<<<<< HEAD
  return <section id="sophie-chat-demo" className={styles.chat} role="dialog" aria-modal="false" aria-labelledby="sophie-chat-title">
=======
  return <section id="sophie-chat-demo" className={styles.chat} role="dialog" aria-modal="false" aria-labelledby="sophie-chat-title" lang={language}>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
    <header className={styles.header}>
      <div className={styles.identity}><span className={styles.botIcon}><Image src="/meals/girl.png" alt="" width={26} height={26} unoptimized /></span><div><h2 id="sophie-chat-title">Sophie AI</h2><span><i />{t("Sales and inventory assistant")}</span></div></div>
      <div className={styles.windowActions}><button type="button" onClick={onClose} aria-label={t("Close Sophie AI chat")}><X size={17} /></button></div>
    </header>
    <div className={styles.thread} ref={scrollRef}>
<<<<<<< HEAD
      <div className={styles.notice}><strong>{t("{1} + Inventory + BOM", forecastLabel)}</strong><span>{t("Stock as of {1} · {2} to {3}", showDate(analysis.asOf), showDate(window.from), showDate(window.to))}</span>
        <div className={styles.topics} role="group" aria-label={t("Chat forecast horizon")}>{([7, 14] as const).map(days => <button type="button" key={days} aria-pressed={horizon === days} onClick={() => setHorizon(days)}>{t("{1} days", days)}</button>)}</div>
=======
      <div className={styles.notice}><strong>{t(forecastLabel)} {t("+ Inventory + BOM")}</strong><span>{t("Stock as of ")}{analysis.asOf} · {window.from} {t("to ")}{window.to}</span>
        <div className={styles.topics} role="group" aria-label={t("Chat forecast horizon")}>{([7, 14] as const).map(days => <button type="button" key={days} aria-pressed={horizon === days} onClick={() => setHorizon(days)}>{days} {t("days")}</button>)}</div>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
      </div>
      <SituationSummary analysis={analysis} show={setTopic} />
      <div className={styles.topics} role="group" aria-label={t("Advice topics")}>{topicTabs.map(item => <button type="button" key={item.id} aria-pressed={topic === item.id || (item.id === "shortage" && topic === "purchase")} onClick={() => setTopic(item.id)}>{t(item.label)}</button>)}</div>
      <NotificationCards key={version} analysis={analysis} topic={topic} decisions={decisions} decide={decide} show={setTopic} />
<<<<<<< HEAD
      <div className={styles.messages} ref={logRef} role="log" aria-label={t("Chat messages")} aria-live="polite">{currentMessages.map((message, i) => {
        const label = message.topic === "purchase" ? "Purchasing" : topicTabs.find(item => item.id === message.topic)?.label;
        const reply = label
          ? t("Showing {1} in the cards above using the shared {2} for {3} days ({4} to {5}).", t(label), forecastLabel.toLowerCase(), horizon, showDate(window.from), showDate(window.to))
          : t("This demo supports fixed topics. Ask about shortages, surplus, menus, expiry, or purchasing.");
        return <div key={i}><p className={styles.userBubble}>{message.user}</p><p className={styles.bubble}>Sophie AI: {reply}</p></div>;
      })}</div>
      <details className={styles.assumptions}><summary>{t("Demo limitations")}</summary><p>{t("Analysis uses the shared forecast, saved recipes, and demo inventory as of {1}. Chart filters do not narrow purchasing scope. Expiry during the period is not simulated. Menu plans apply on the snapshot date only. No LLM or real POs.", showDate(analysis.asOf))}</p></details>
=======
      <div className={styles.messages} ref={logRef} role="log" aria-label={t("Chat messages")} aria-live="polite">{currentMessages.map((message, i) => <div key={i}><p className={styles.userBubble}>{message.user}</p><p className={styles.bubble}>{t("Sophie AI: ")}{message.reply ? t("Showing {1} using the shared {2} for {3} days ({4} to {5}).", t(message.reply === "purchase" ? "purchasing" : topicTabs.find(item => item.id === message.reply)?.label ?? "Shortages"), t(forecastLabel), horizon, formatDate(window.from), formatDate(window.to)) : t("This demo supports fixed topics. Ask about shortages, surplus, menus, expiry, or purchasing.")}</p></div>)}</div>
      <details className={styles.assumptions}><summary>{t("Demo limitations")}</summary><p>{t("Analysis uses the shared forecast, saved recipes, and demo inventory as of ")}{analysis.asOf}{t(". Chart filters do not narrow purchasing scope. Expiry during the period is not simulated. Menu plans apply on the snapshot date only. No LLM or real POs.")}</p></details>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
    </div>
    <form className={styles.composer} onSubmit={send}>
      <label className={styles.inputLabel} htmlFor="sophie-demo-message">{t("Message Sophie AI")}</label>
      <input ref={inputRef} id="sophie-demo-message" value={input} maxLength={300} onChange={event => setInput(event.target.value)} placeholder={t("Ask Sophie AI…")} autoComplete="off" />
      <button type="submit" disabled={!input.trim()} aria-label={t("Send message")}><Send size={18} aria-hidden="true" /></button>
    </form>
    <p className={styles.footnote}>{t("Prototype · Responses do not change Inventory or create real POs.")}</p>
  </section>;
}
