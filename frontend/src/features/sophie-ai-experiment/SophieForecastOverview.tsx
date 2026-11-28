import type { AdviceCardKind, MessengerAdviceSnapshot } from "./adviceMessengerAdapter";
import { adviceCopy } from "./adviceMessengerAdapter";
import { rankVerifiedMenuSales, type VerifiedSalesHistory } from "./sophieMessengerController";

type Styles = Partial<Record<"summary" | "metrics" | "card" | "cardHeading" | "count" | "caption" | "ranking", string>>;
export function SophieForecastOverview({ snapshot, onTopic, styles = {}, history }: { snapshot: MessengerAdviceSnapshot; onTopic: (topic: AdviceCardKind | "all") => void; styles?: Styles; history?: VerifiedSalesHistory }) {
  const c = (en: string, th: string) => adviceCopy(snapshot.locale, en, th);
  if (!snapshot.demo || snapshot.engineResult.dataSource !== "fixture" || snapshot.engineResult.sourceType !== "demo") return <p>{c("No verified data is available yet.", "ยังไม่มีข้อมูลที่ตรวจสอบได้")}</p>;
  const ranks = rankVerifiedMenuSales(history, { mode: "demo", asOfDate: snapshot.asOfDate });
  return <>
    <section className={styles.summary} aria-label={c("Forecast overview", "ภาพรวมพยากรณ์")}>
      <h3>{c("Forecast overview", "ภาพรวมพยากรณ์")}</h3>
      <p>{snapshot.periodStart} – {snapshot.periodEnd}</p>
      <p>{c("Menus in scope", "เมนูในขอบเขต")}: {snapshot.engineResult.menuScope.length} · {c("Ingredients checked", "วัตถุดิบที่ตรวจ")}: {snapshot.engineResult.ingredients.length}</p>
      <div className={styles.metrics}>
        {(["shortage", "surplus", "reorder"] as const).map(kind => <button type="button" key={kind} onClick={() => onTopic(kind)}><strong>{snapshot.cards.filter(card => card.kind === kind).length}</strong><span>{({ shortage: c("Shortage checks", "รายการตรวจขาด"), surplus: c("Surplus checks", "รายการส่วนเกิน"), reorder: c("Reorder checks", "รายการตรวจเติมสต็อก") })[kind]}</span></button>)}
      </div>
      <details><summary>{c("Forecast source and limitations", "แหล่ง Forecast และข้อจำกัด")}</summary>
        <p>DEMO · {c("Stock as of", "สต็อก ณ")} {snapshot.asOfDate}<br />Run: {snapshot.forecastRunId}<br />Model: {snapshot.engineResult.modelVersion}</p>
        <p>{snapshot.engineResult.status === "calculated" ? c("Calculated under the stated Demo assumptions.", "คำนวณภายใต้สมมติฐาน Demo ที่ระบุ") : c("Incomplete data. Review the warnings before using any recommendation.", "ข้อมูลยังไม่ครบ โปรดตรวจคำเตือนก่อนใช้คำแนะนำ")}</p>
      </details>
    </section>
    <section className={`${styles.card ?? ""} ${styles.ranking ?? ""}`} aria-label={c("Historical menu sales", "ยอดขายเมนูย้อนหลัง")}>
      <h3>{c("Historical menu sales", "ยอดขายเมนูย้อนหลัง")}</h3>
      {ranks ? <><p className={styles.caption}>{ranks.from} – {ranks.through}</p>{(["top", "low"] as const).map(kind => <div key={kind}><h4>{kind === "top" ? c("Top selling", "ขายดีที่สุด") : c("Low selling", "ขายน้อยที่สุด")}</h4><ol>{ranks[kind].map(row => <li key={row.menuSkuId}>{row.name}: {new Intl.NumberFormat(snapshot.locale).format(row.quantity)} {c("units sold", "หน่วยที่ขาย")}</li>)}</ol></div>)}</> : <><p>{c("Top selling / Low selling", "ขายดีที่สุด / ขายน้อยที่สุด")}</p><p>{c("No verified data is available yet.", "ยังไม่มีข้อมูลที่ตรวจสอบได้")}</p><p className={styles.caption}>{c("Requires verified historical net sales and complete menu coverage.", "ต้องใช้ยอดขายย้อนหลังสุทธิและขอบเขตเมนูที่ยืนยันครบแล้ว")}</p></>}
    </section>
  </>;
}
