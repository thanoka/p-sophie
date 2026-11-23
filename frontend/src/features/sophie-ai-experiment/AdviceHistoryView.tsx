"use client";

import { useState } from "react";
import { adviceCopy, type AdviceLocale } from "./adviceMessengerAdapter";
import type { AdviceHistoryEntry, HistoryStatus } from "./adviceHistoryRepository";

export type HistoryViewStyles = Partial<Record<"cards" | "card" | "cardHeading" | "count" | "topics" | "scenario" | "notice" | "caption", string>>;
export function AdviceHistoryView({ entries, locale, onDecision, styles = {} }: {
  entries: AdviceHistoryEntry[]; locale: AdviceLocale;
  onDecision: (adviceId: string, status: HistoryStatus, reason: string) => boolean | Promise<boolean>;
  styles?: HistoryViewStyles;
}) {
  const c = (en: string, th: string) => adviceCopy(locale, en, th);
  const [filter, setFilter] = useState<HistoryStatus | "all">("all");
  const [kind, setKind] = useState("all");
  const [run, setRun] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const labels: Record<HistoryStatus, string> = { viewed: c("Viewed", "เปิดดูแล้ว"), acknowledged: c("Acknowledged", "รับทราบแล้ว"), approved: c("Approved", "อนุมัติแล้ว"), rejected: c("Rejected", "ปฏิเสธแล้ว") };
  const actions = { acknowledged: c("Acknowledge", "รับทราบ"), approved: c("Approve", "อนุมัติ"), rejected: c("Reject", "ปฏิเสธ") };
  const fieldStyle = { width: "100%", maxWidth: "100%", boxSizing: "border-box" as const, background: "var(--surface)", color: "var(--text)", border: "1px solid var(--line)", borderRadius: 6, padding: 6, font: "inherit" };
  const kinds: Record<string, string> = { shortage: c("Shortage", "วัตถุดิบขาด"), surplus: c("Surplus", "ส่วนเกิน"), reorder: c("Reorder", "เสนอเติมสต็อก"), warning: c("Warning", "ข้อควรระวัง"), data_quality: c("Data quality", "คุณภาพข้อมูล") };
  const showTime = (value: string) => new Intl.DateTimeFormat(locale === "th" ? "th-TH-u-ca-gregory" : "en-GB", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "medium" }).format(new Date(value));
  const visible = entries.filter(entry => (filter === "all" || entry.status === filter) && (kind === "all" || entry.adviceType === kind) && (!run.trim() || entry.forecastRunId.includes(run.trim()))).sort((a, b) => (sort === "newest" ? -1 : 1) * (Date.parse(a.recordedAt) - Date.parse(b.recordedAt)) || a.adviceId.localeCompare(b.adviceId));
  return <section className={styles.cards} aria-label={c("Advice History", "ประวัติคำแนะนำ")}>
    <p>{c("Local History only. Approving records a decision and creates no purchase order. Times: Asia/Bangkok. Decisions are final in this demo.", "ประวัติในเครื่องเท่านั้น การอนุมัติบันทึกการตัดสินใจและไม่สร้าง PO เวลา Asia/Bangkok การตัดสินใจเป็นสถานะสุดท้ายใน Demo นี้")}</p>
    <div className={styles.scenario}>
      <label>{c("Decision status", "สถานะการตัดสินใจ")} <select value={filter} onChange={event => setFilter(event.target.value as typeof filter)}><option value="all">{c("All", "ทั้งหมด")}</option>{Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>{c("Advice type", "ประเภทคำแนะนำ")} <select value={kind} onChange={event => setKind(event.target.value)}><option value="all">{c("All", "ทั้งหมด")}</option>{Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>{c("Forecast Run ID filter", "กรอง Forecast Run ID")} <input style={fieldStyle} value={run} onChange={event => setRun(event.target.value)} maxLength={200} /></label>
      <label>{c("Sort", "เรียงลำดับ")} <select value={sort} onChange={event => setSort(event.target.value as typeof sort)}><option value="newest">{c("Newest first", "ใหม่ก่อน")}</option><option value="oldest">{c("Oldest first", "เก่าก่อน")}</option></select></label>
    </div>
    {!visible.length && <p role="status">{c("No saved advice matches these filters. Open an advice card and select Save Viewed to Demo History.", "ไม่มีประวัติตรงกับตัวกรอง เปิดรายละเอียดการ์ดแล้วเลือกบันทึก Viewed ลง Demo History")}</p>}
    {visible.map(entry => <article key={entry.historyId} className={styles.card} style={{ overflowWrap: "anywhere" }}>
      <div className={styles.cardHeading}><h3>{entry.advice.title}</h3><strong>{entry.mode === "demo" ? "DEMO" : entry.mode === "simulation" ? "SIMULATION" : c("LIVE DATA", "ข้อมูลจริง LIVE")}</strong></div>
      {entry.mode === "simulation" && <p>Simulation ID: {entry.simulationId}</p>}
      <p><time dateTime={entry.recordedAt}>{showTime(entry.recordedAt)}</time> · {kinds[entry.adviceType]} · {labels[entry.status]}</p>
      <p>Forecast Run ID: {entry.forecastRunId}<br />Model: {entry.modelVersion}<br />{c("As of", "ข้อมูล ณ")}: {entry.asOfDate}<br />Snapshot: {entry.snapshotId}<br />Source: {entry.sourceType}</p>
      <p>{entry.advice.message}</p>
      <details><summary>{c("Saved advice and audit trail", "รายละเอียดที่บันทึกและประวัติการตัดสินใจ")}</summary>
        <ul>{entry.advice.details.map((line, i) => <li key={i}>{line}</li>)}</ul>
        <ul>{entry.advice.limitations.map((line, i) => <li key={i}>{line}</li>)}</ul>
        <ol>{entry.events.map((event, i) => <li key={i}>{showTime(event.occurredAt)} · {labels[event.status]} · {c("Operator", "ผู้ดำเนินการ")}: {event.actor ?? c("Unknown (not authenticated)", "ไม่ทราบ (ยังไม่มีการยืนยันตัวตน)")}<p>{c("Reason", "เหตุผล")}: {event.reason ?? c("Not provided", "ไม่ได้ระบุ")}</p></li>)}</ol>
        <p className={styles.caption}>Advice ID: {entry.adviceId}</p>
      </details>
      {entry.status !== "approved" && entry.status !== "rejected" && <>
        <label className={styles.scenario}>{c("Decision reason (optional)", "เหตุผลการตัดสินใจ (ไม่บังคับ)")}<textarea style={fieldStyle} rows={2} maxLength={500} value={reasons[entry.adviceId] ?? ""} onChange={event => setReasons(previous => ({ ...previous, [entry.adviceId]: event.target.value }))} /></label>
        <div className={styles.topics} role="group" aria-label={c("Record History decision", "บันทึกการตัดสินใจในประวัติ")}>
          {(["acknowledged", "approved", "rejected"] as const).filter(status => status !== entry.status).map(status => <button type="button" key={status} onClick={async () => { if (await onDecision(entry.adviceId, status, reasons[entry.adviceId] ?? "")) setReasons(previous => ({ ...previous, [entry.adviceId]: "" })); }}>{actions[status]}</button>)}
        </div>
      </>}
    </article>)}
  </section>;
}
