"use client";

import type { AdviceCardKind, MessengerAdviceSnapshot } from "./adviceMessengerAdapter";
import { adviceCopy } from "./adviceMessengerAdapter";

// Reuse the existing Messenger's CSS module and theme via explicit class names.
type Styles = Partial<Record<"cards" | "card" | "cardHeading" | "count" | "notice" | "topics" | "caption", string>>;
export function AdviceMessengerCards({ snapshot, topic, styles = {}, onSaveAdvice, savedAdviceIds = [], sourceLabel = "DEMO", summarizeUnknownPO = false }: { snapshot: MessengerAdviceSnapshot; topic: AdviceCardKind | "all"; styles?: Styles; onSaveAdvice?: (adviceId: string) => void; savedAdviceIds?: readonly string[]; sourceLabel?: "DEMO" | "SIMULATION"; summarizeUnknownPO?: boolean }) {
  const c = (en: string, th: string) => adviceCopy(snapshot.locale, en, th);
  const visible = snapshot.cards.filter(card => topic === "all" || card.kind === topic);
  const labels: Record<AdviceCardKind, string> = { shortage: c("Shortage", "วัตถุดิบขาด"), surplus: c("Surplus", "วัตถุดิบส่วนเกิน"), reorder: c("Reorder", "เสนอเติมสต็อก"), warning: c("Warning", "ข้อควรระวัง"), data_quality: c("Data quality", "คุณภาพข้อมูล") };
  const groups = [...new Set(visible.map(card => card.kind))];
  const renderCard = (card: typeof visible[number]) => <article className={styles.card} key={card.adviceId} data-advice-id={card.adviceId} data-kind={card.kind}>
    <div className={styles.cardHeading}><h3>{card.title}</h3><span className={styles.count}>{labels[card.kind]}</span></div>
    <p>{card.message}</p>
    {card.certainty !== "exact" && <strong>{card.certainty === "lower_bound" ? c("Lower bound — incomplete data", "ค่าขั้นต่ำ — ข้อมูลยังไม่ครบ") : c("Unavailable / needs data", "ยังสรุปไม่ได้ / ต้องการข้อมูล")}</strong>}
    <p className={styles.caption}>{snapshot.periodStart} – {snapshot.periodEnd}</p>
    {card.limitations.length > 0 && <ul>{card.limitations.map((limit, i) => <li key={i}>{limit}</li>)}</ul>}
    <details><summary>{c("View details", "ดูรายละเอียด")}: {card.title}</summary><ul>{card.details.map((detail, i) => <li key={i}>{detail}</li>)}</ul>
      {onSaveAdvice && <button type="button" disabled={savedAdviceIds.includes(card.adviceId)} onClick={() => onSaveAdvice(card.adviceId)}>{savedAdviceIds.includes(card.adviceId) ? c("Saved to Demo History", "บันทึกในประวัติ Demo แล้ว") : c("Save Viewed to Demo History", "บันทึก Viewed ลง Demo History")}</button>}
    </details>
  </article>;
  return <div className={styles.cards} aria-label={sourceLabel === "SIMULATION" ? "SIMULATION advice cards" : c("V4 DEMO advice cards", "การ์ดคำแนะนำ V4 DEMO")}>
    {groups.map(kind => { const group = visible.filter(card => card.kind === kind); const unknownPO = summarizeUnknownPO && kind === "reorder" ? group.filter(card => card.certainty === "unavailable" && snapshot.engineResult.ingredients.some(row => row.ingredientSkuId === card.ingredientSkuId && row.pendingPurchaseOrder.status === "unknown")) : []; const unknownIds = new Set(unknownPO.map(card => card.adviceId)); const cards = group.filter(card => !unknownIds.has(card.adviceId)); return <section className={styles.cards} key={kind} aria-label={labels[kind]}>
      <h3>{labels[kind]}</h3>
      {unknownPO.length > 0 && <article className={styles.card} data-kind="data_quality" aria-label="Pending PO summary"><div className={styles.cardHeading}><h3>{c("Pending POs need verification", "ต้องยืนยัน PO ค้างรับ")}</h3><span className={styles.count}>{unknownPO.length} {c("ingredients", "วัตถุดิบ")}</span></div><p>{c("Pending quantities are Unknown. Exact reorder amounts remain unavailable; no purchase orders are created.", "ยอดค้างรับเป็น Unknown จึงยังไม่ระบุยอดสั่งซื้อแน่นอน และไม่สร้างใบสั่งซื้อ")}</p><details><summary>{c("Review affected ingredients", "ดูวัตถุดิบที่ต้องตรวจ")} ({unknownPO.length})</summary><div className={styles.cards}>{unknownPO.map(renderCard)}</div></details></article>}
      {cards.slice(0, 3).map(renderCard)}
      {cards.length > 3 && <details><summary>{c("Show more", "ดูเพิ่มเติม")} ({cards.length - 3}) — {labels[kind]}</summary>{cards.slice(3).map(renderCard)}</details>}
    </section>; })}
    {!visible.length && <p role="status">{c("No cards in this category. This is not a claim that stock is sufficient; review data checks.", "ไม่มีการ์ดในหมวดนี้ ไม่ได้ยืนยันว่าสต็อกเพียงพอ โปรดตรวจคุณภาพข้อมูล")}</p>}
    {topic !== "all" && topic !== "data_quality" && snapshot.cards.some(card => card.kind === "data_quality") && <details><summary>{c("Data quality checks for this run", "ข้อจำกัดคุณภาพข้อมูลของรอบนี้")}</summary>{snapshot.cards.filter(card => card.kind === "data_quality").map(renderCard)}</details>}
  </div>;
}
