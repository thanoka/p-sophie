"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { Send, X } from "lucide-react";
import { NotificationCards, SituationSummary, topicTabs, type Topic } from "./NotificationCards";
import { useSharedAnalysis } from "./SharedAnalysisProvider";
import styles from "./sophie-demo.module.css";

export function SophieChatDemo({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { analysis, version, horizon, setHorizon, forecast, window, topic, setTopic, decisions, decide } = useSharedAnalysis();
  const forecastLabel = forecast.kind === "pos" ? "POS-based forecast" : "Sample forecast";
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<{ version: string; user: string; reply: string }[]>([]);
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
    const topicName = found === "purchase" ? "purchasing" : topicTabs.find(item => item.id === found)?.label;
    setMessages(previous => [...previous.filter(message => message.version === version).slice(-5), { version, user: text, reply: found ? `Showing ${topicName} in the cards above using the shared ${forecastLabel.toLowerCase()} for ${horizon} days (${window.from} to ${window.to}).` : "This demo supports fixed topics. Ask about shortages, surplus, menus, expiry, or purchasing." }]);
    setInput("");
  }

  if (!open) return null;
  return <section id="sophie-chat-demo" className={styles.chat} role="dialog" aria-modal="false" aria-labelledby="sophie-chat-title" lang="en">
    <header className={styles.header}>
      <div className={styles.identity}><span className={styles.botIcon}><Image src="/meals/girl.png" alt="" width={26} height={26} unoptimized /></span><div><h2 id="sophie-chat-title">Sophie AI</h2><span><i />Sales and inventory assistant</span></div></div>
      <div className={styles.windowActions}><button type="button" onClick={onClose} aria-label="Close Sophie AI chat"><X size={17} /></button></div>
    </header>
    <div className={styles.thread} ref={scrollRef}>
      <div className={styles.notice}><strong>{forecastLabel} + Inventory + BOM</strong><span>Stock as of {analysis.asOf} · {window.from} to {window.to}</span>
        <div className={styles.topics} role="group" aria-label="Chat forecast horizon">{([7, 14] as const).map(days => <button type="button" key={days} aria-pressed={horizon === days} onClick={() => setHorizon(days)}>{days} days</button>)}</div>
      </div>
      <SituationSummary analysis={analysis} show={setTopic} />
      <div className={styles.topics} role="group" aria-label="Advice topics">{topicTabs.map(item => <button type="button" key={item.id} aria-pressed={topic === item.id || (item.id === "shortage" && topic === "purchase")} onClick={() => setTopic(item.id)}>{item.label}</button>)}</div>
      <NotificationCards key={version} analysis={analysis} topic={topic} decisions={decisions} decide={decide} show={setTopic} />
      <div className={styles.messages} ref={logRef} role="log" aria-label="Chat messages" aria-live="polite">{currentMessages.map((message, i) => <div key={i}><p className={styles.userBubble}>{message.user}</p><p className={styles.bubble}>Sophie AI: {message.reply}</p></div>)}</div>
      <details className={styles.assumptions}><summary>Demo limitations</summary><p>Analysis uses the shared forecast, saved recipes, and demo inventory as of {analysis.asOf}. Chart filters do not narrow purchasing scope. Expiry during the period is not simulated. Menu plans apply on the snapshot date only. No LLM or real POs.</p></details>
    </div>
    <form className={styles.composer} onSubmit={send}>
      <label className={styles.inputLabel} htmlFor="sophie-demo-message">Message Sophie AI</label>
      <input ref={inputRef} id="sophie-demo-message" value={input} maxLength={300} onChange={event => setInput(event.target.value)} placeholder="Ask Sophie AI…" autoComplete="off" />
      <button type="submit" disabled={!input.trim()} aria-label="Send message"><Send size={18} aria-hidden="true" /></button>
    </form>
    <p className={styles.footnote}>Prototype · Responses do not change Inventory or create real POs.</p>
  </section>;
}
