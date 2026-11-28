import type { AdviceLocale } from "./adviceMessengerAdapter";
import { adviceCopy } from "./adviceMessengerAdapter";
import type { AssistantClientResult } from "./liveAssistantClient";

export function LiveAssistantAnswer({ result, locale, onRetry }: { result?: AssistantClientResult | { status: "pending" }; locale: AdviceLocale; onRetry?: () => void }) {
  const c = (en: string, th: string) => adviceCopy(locale, en, th);
  if (!result || result.status === "pending") return <p role="status">{c("Reading the selected Supabase data…", "กำลังตรวจข้อมูล Supabase ตามวันที่เลือก…")}</p>;
  if (result.status === "error") return <div role="alert"><p>{result.code === "AUTHENTICATION_REQUIRED" ? c("Please sign in again.", "กรุณาเข้าสู่ระบบอีกครั้ง") : result.code === "PERMISSION_DENIED" ? c("Your current permissions do not allow this read.", "สิทธิ์ปัจจุบันไม่อนุญาตให้อ่านข้อมูลนี้") : c("The data request failed. No Demo data was substituted.", "อ่านข้อมูลไม่สำเร็จ ไม่มีการแทนด้วยข้อมูล Demo")}</p>{onRetry && <button type="button" onClick={onRetry}>{c("Try again", "ลองอีกครั้ง")}</button>}</div>;
  const reply = result.reply;
  const reasons: Record<string, string> = {
    PYTHON_V4_INFERENCE_PENDING: c("Forecast is waiting for the verified Python V4 inference result.", "พยากรณ์ยังรอผล Python V4 Inference ที่ตรวจสอบแล้ว"),
    CANCEL_REFUND_AND_COVERAGE_RULES_NOT_VERIFIED: c("Cancellation, refund and historical coverage rules are not confirmed. Net-sales ranking is paused.", "ยังไม่ยืนยันกฎยกเลิก คืนสินค้า และความครบของข้อมูล จึงยังสรุปอันดับยอดขายสุทธิไม่ได้"),
    LOW_STOCK_THRESHOLDS_NOT_VERIFIED: c("Low-stock thresholds and their units are not confirmed.", "ยังไม่ยืนยันเกณฑ์สต็อกต่ำและหน่วยของแต่ละวัตถุดิบ"),
    POS_STABLE_KEY_OR_NARROWER_RANGE_REQUIRED: c("The range exceeds one complete read. A verified POS key or a narrower range is required.", "ข้อมูลเกินหนึ่งคำขอที่อ่านได้ครบ ต้องยืนยันคีย์ POS หรือเลือกช่วงวันที่แคบลง"),
    NET_REVENUE_MAPPING_AND_CURRENCY_NOT_VERIFIED: c("Net revenue and currency mapping are not confirmed.", "ยังไม่ยืนยันคอลัมน์รายได้สุทธิและสกุลเงิน"),
    EVENT_SCHEMA_AND_KNOWN_ON_NOT_VERIFIED: c("Event columns and the date the information became known are not confirmed.", "ยังไม่ยืนยันคอลัมน์กิจกรรมและวันที่รับรู้ข้อมูล"),
    V4_FORECAST_BOM_PACK_SIZE_PENDING_PO_AND_TIMING_REQUIRED: c("Reorder advice still needs V4 demand, complete BOMs, pack sizes, pending receipts and timing checks.", "คำแนะนำสั่งซื้อยังต้องใช้ความต้องการ V4, BOM ครบ, ขนาดหน่วยซื้อ, ยอดค้างรับ และวันรับสินค้า"),
    FUTURE_DATASET_REQUIRES_SIMULATION: c("Future-dated records require an explicit Simulation selection.", "ข้อมูลหลังวันนี้ต้องเลือก Simulation อย่างชัดเจน"),
    MISSING_MASTER_SKUS_IN_SNAPSHOT_NO_ZERO_FILL: c("Some master SKUs have no snapshot; their stock remains unknown.", "บาง SKU ไม่มี Snapshot สต็อกของรายการเหล่านั้นยังไม่ทราบ"),
    OBSERVED_MENU_SCOPE_NO_ZERO_SALES_IMPUTATION: c("Ranking covers menus with observed sales; missing menus are not assigned zero.", "จัดอันดับเฉพาะเมนูที่มีรายการขาย ไม่แทนเมนูที่ไม่มีข้อมูลด้วยศูนย์"),
    DISPLAY_LIMIT_APPLIED: c("Only the bounded result list is displayed.", "แสดงผลเฉพาะรายการภายในจำนวนที่จำกัด"),
    CURRENT_DAY_COMPLETENESS_NOT_VERIFIED: c("Today's closing/completeness has not been confirmed.", "ยังไม่ยืนยันการปิดยอดและความครบของข้อมูลวันนี้"),
  };
  const quality = reply.mode === "simulation" ? reply.quality.futureDataset ? "FUTURE DATASET / SIMULATION" : "HISTORICAL SIMULATION" : reply.quality.status === "live_verified" ? "LIVE VERIFIED" : c("LIVE — partial / needs data", "LIVE — ข้อมูลบางส่วน / รอยืนยัน");
  return <article aria-label={c("Supabase assistant result", "ผลผู้ช่วยจาก Supabase")}>
    <strong>{quality}</strong>
    {reply.intent === "high_stock" && <p>{c("Stock is ranked within each base unit. Forecast-based surplus assessment is still waiting for V4.", "เรียงสต็อกภายในหน่วยเดียวกัน การประเมินส่วนเกินจากพยากรณ์ยังรอ V4")}</p>}
    <p>{c("Data source", "แหล่งข้อมูล")}: Supabase · {c("As of", "ข้อมูล ณ")}: {reply.asOfDate}<br />{c("Period", "ช่วงข้อมูล")}: {reply.range.from} – {reply.range.through}<br />{c("Unit", "หน่วย")}: {reply.unit}</p>
    <details><summary>{c("Aggregation and scope", "วิธีรวมข้อมูลและขอบเขต")}</summary><p>{reply.aggregation}</p><p>{c("Only rows visible to your authenticated permissions", "เฉพาะแถวที่สิทธิ์ผู้ใช้ปัจจุบันมองเห็น")}{reply.scope.storeId ? ` · ${reply.scope.storeId}` : ""}</p></details>
    {!["success", "partial"].includes(reply.status) && <p>{c("No verified data is available for this answer yet.", "ยังไม่มีข้อมูลที่ตรวจสอบได้สำหรับคำตอบนี้")}</p>}
    {reply.rows.length > 0 && <ul>{reply.rows.map(row => <li key={row.id}><strong>{row.name}</strong>{row.quantity !== null ? `: ${new Intl.NumberFormat(locale, { maximumFractionDigits: 20 }).format(row.quantity)} ${row.unit}` : ""}{row.details?.map((line, index) => <p key={index}>{line}</p>)}</li>)}</ul>}
    {reply.comparison && <div><p>{c("Selected period", "ช่วงที่เลือก")}: {reply.comparison.firstTotal} {reply.unit}<br />{reply.compareRange?.from} – {reply.compareRange?.through}: {reply.comparison.secondTotal} {reply.unit}<br />{c("Change", "เปลี่ยนแปลง")}: {reply.comparison.change} {reply.unit} · {reply.comparison.percentageChange === null ? c("Percentage unknown", "เปอร์เซ็นต์ยังไม่ทราบ") : `${reply.comparison.percentageChange.toFixed(2)}%`}</p></div>}
    {!reply.rows.length && reply.status === "success" && <p>{c("No rows matched the verified condition in this scope.", "ไม่พบรายการตรงเงื่อนไขที่ยืนยันแล้วในขอบเขตนี้")}</p>}
    {reply.quality.codes.length > 0 && <ul>{reply.quality.codes.map(code => <li key={code}>{reasons[code] ?? c("This result needs an additional data/permission/quality check.", "ผลนี้ยังต้องตรวจข้อมูล สิทธิ์ หรือคุณภาพเพิ่มเติม")}<details><summary>{c("Check reference", "รหัสรายการตรวจ")}</summary>{code}</details></li>)}</ul>}
  </article>;
}
