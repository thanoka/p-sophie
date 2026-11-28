import type { CalculationStatus, SuggestAdviceResult } from "./suggestAdviceContract";

export type AdviceCardKind = "shortage" | "surplus" | "reorder" | "warning" | "data_quality";
export type AdviceLocale = "en" | "th";
export interface MessengerAdviceCard {
  adviceId: string;
  forecastRunId: string;
  kind: AdviceCardKind;
  ingredientSkuId: string | null;
  title: string;
  message: string;
  certainty: CalculationStatus;
  limitations: string[];
  details: string[];
}
/** Future History payload, not a persistence operation. Store a detached snapshot. */
export interface MessengerAdviceSnapshot {
  schemaVersion: "1.0.0";
  snapshotKey: string;
  analysisId: string;
  forecastRunId: string;
  inventorySnapshotId: string;
  generatedAt: string;
  asOfDate: string;
  periodStart: string;
  periodEnd: string;
  locale: AdviceLocale;
  demo: boolean;
  cards: MessengerAdviceCard[];
  engineResult: SuggestAdviceResult;
}
export const adviceCopy = (locale: AdviceLocale, en: string, th: string) => locale === "th" ? th : en;
export function adaptAdviceForMessenger(result: SuggestAdviceResult, locale: AdviceLocale, maximumFractionDigits = 20): MessengerAdviceSnapshot {
  const copy = (en: string, th: string) => adviceCopy(locale, en, th);
  const snapshotKey = JSON.stringify([result.forecastRunId, result.inventorySnapshotId, result.algorithmVersion, result.asOfDate, result.periodStart, result.periodEnd, result.sourceType, result.dataSource, [...result.menuScope].sort()]);
  const q = (value: number | null, unit = "") => value === null ? copy("Unknown", "ยังไม่ทราบ") : `${new Intl.NumberFormat(locale === "th" ? "th-TH" : "en-US", { maximumFractionDigits }).format(value)}${unit ? ` ${unit}` : ""}`;
  const cards: MessengerAdviceCard[] = [];
  const add = (kind: AdviceCardKind, ingredientSkuId: string | null, key: string, title: string, message: string, certainty: CalculationStatus, limitations: string[], details: string[]) => cards.push({ adviceId: JSON.stringify([snapshotKey, kind, key]), forecastRunId: result.forecastRunId, kind, ingredientSkuId, title, message, certainty, limitations, details: [`${copy("Period", "ช่วงเวลา")}: ${result.periodStart} – ${result.periodEnd}`, `${copy("Stock as of", "สต็อก ณ")}: ${result.asOfDate}`, ...details] });
  for (const item of result.ingredients) {
    const name = item.ingredientName ?? item.ingredientSkuId, unit = item.baseUnit ?? "";
    const limits = item.demand.status === "lower_bound" ? [copy("Lower bound only: missing recipes or forecast points may add demand. No surplus or final order is established.", "เป็นเพียงค่าขั้นต่ำ: สูตรหรือพยากรณ์ที่ขาดอาจเพิ่มความต้องการ ยังสรุปส่วนเกินหรือยอดสั่งซื้อไม่ได้")]
      : item.demand.status === "unavailable" ? [copy("Unavailable: units or ingredient data are not verified. Do not interpret missing values as zero.", "ยังคำนวณไม่ได้: หน่วยหรือข้อมูลวัตถุดิบยังไม่ยืนยัน ค่าที่ขาดไม่ใช่ศูนย์")] : [];
    const details = [
      `${copy("Forecast × BOM demand", "ความต้องการจาก Forecast × BOM")}: ${q(item.demand.quantity, unit)}`,
      `${copy("Available stock", "สต็อกที่มี")}: ${q(item.availableStock, unit)}`,
      `${copy("Pending PO", "PO ที่รอรับ")}: ${item.pendingPurchaseOrder.status === "unknown" ? copy("Unknown — not treated as zero", "Unknown — ไม่แทนค่าเป็นศูนย์") : q(item.pendingPurchaseOrder.quantityBase, unit)}`,
      ...item.demand.contributions.map(part => `${part.menuSkuId}: ${q(part.forecastQuantity)} × ${q(part.bomQuantity, part.unit)} = ${q(part.ingredientQuantity, part.unit)}`),
    ];
    if (item.shortage.quantity === null || item.shortage.status !== "exact" || item.shortage.quantity > 0) {
      const message = item.shortage.status === "unavailable" ? copy("Shortage cannot be calculated from the available data.", "ยังคำนวณปริมาณขาดจากข้อมูลนี้ไม่ได้") : `${item.shortage.status === "lower_bound" ? copy("Shortage at least", "ขาดอย่างน้อย") : copy("Forecast-based shortage", "คาดว่าขาดตาม Forecast")}: ${q(item.shortage.quantity, unit)}`;
      add("shortage", item.ingredientSkuId, item.ingredientSkuId, name, message, item.shortage.status, limits, [...details, copy("Reason: forecast ingredient demand exceeds on-hand stock; pending receipts are separate.", "เหตุผล: เปรียบเทียบความต้องการวัตถุดิบกับสต็อก โดยแยกยอดรอรับออกจากกัน")]);
    }
    if (item.surplus.status === "exact" && item.surplus.quantity !== null && item.surplus.quantity > 0) add("surplus", item.ingredientSkuId, item.ingredientSkuId, name, `${copy("Horizon remainder", "คงเหลือหลังช่วง Forecast")}: ${q(item.surplus.quantity, unit)}`, "exact", [copy("This does not prove ingredients are sufficient for another menu.", "ผลนี้ไม่ได้ยืนยันว่าวัตถุดิบครบสำหรับทำเมนูอื่น")], [...details, copy("Reason: on-hand stock minus demand from every menu in the declared scope.", "เหตุผล: สต็อกหักความต้องการทุกเมนูในขอบเขตที่ตรวจแล้ว")]);
    const canOrder = result.completeDemand && item.reorder.status === "calculated" && item.pendingPurchaseOrder.status === "known" && item.reorder.quantityBase !== null;
    if (!canOrder || item.reorder.quantityBase! > 0) add("reorder", item.ingredientSkuId, item.ingredientSkuId, name,
      canOrder ? `${copy("Suggested top-up", "เสนอเติมสต็อก")}: ${q(item.reorder.quantityBase, unit)} (${q(item.reorder.purchaseUnits)} ${copy("purchase units", "หน่วยซื้อ")})` : copy("Order quantity is not finalized — review missing data.", "ยังไม่ระบุยอดสั่งซื้อแน่นอน — ต้องตรวจข้อมูลที่ขาด"),
      canOrder ? "exact" : "unavailable", [...limits, ...(!canOrder ? [item.pendingPurchaseOrder.status === "unknown" ? copy("Pending PO is Unknown; no exact purchase amount is shown.", "Pending PO เป็น Unknown จึงไม่แสดงยอดสั่งซื้อที่แน่นอน") : copy("Recipe, unit, stock or purchasing policy checks are incomplete.", "การตรวจสูตร หน่วย สต็อก หรือนโยบายจัดซื้อยังไม่ครบ")] : []), copy("Weekly totals do not assess delivery timing or expiry; this card creates no PO.", "ยอดรายสัปดาห์ยังไม่ตรวจจังหวะรับสินค้าและหมดอายุ การ์ดนี้ไม่สร้าง PO")],
      [...details, `${copy("Pack size", "ขนาดหน่วยซื้อ")}: ${q(item.reorder.packSizeBase, unit)}`, `${copy("MOQ (purchase units)", "MOQ (หน่วยซื้อ)")}: ${q(item.reorder.minimumPurchaseUnits)}`, `${copy("Lead / safety days", "วันจัดส่ง / วันสำรอง")}: ${q(item.reorder.leadDays)} / ${q(item.reorder.safetyDays)}`, `${copy("Checks", "รายการตรวจ")}: ${item.reorder.blockers.join(", ") || copy("Complete under stated assumptions", "ครบภายใต้สมมติฐานที่ระบุ")}`]);
  }
  // Group by code, retaining every unique affected ingredient/menu/message for expansion.
  const groups = new Map<string, typeof result.warnings>();
  for (const warning of result.warnings) groups.set(warning.code, [...(groups.get(warning.code) ?? []), warning]);
  for (const [code, warnings] of groups) {
    const kind = warnings.some(w => w.severity === "blocking") ? "data_quality" : "warning";
    const thaiChecks: Record<typeof warnings[number]["code"], string> = {
      AS_OF_MISMATCH: "วันที่สต็อกไม่ตรงกับ Forecast", SOURCE_MISMATCH: "ชนิดแหล่งข้อมูลไม่ตรงกัน ห้ามผสมข้อมูลจริงกับ Demo", INVENTORY_NOT_READY: "สต็อกขาด ไม่ครบ หรือเก่าเกินไป", MISSING_BOM: "ยังไม่ยืนยันสูตรครบทุกส่วน", INCOMPLETE_FORECAST: "Forecast บางเมนูหรือบางสัปดาห์ไม่ครบ", UNIT_MISMATCH: "หน่วยในสูตร สต็อก หรือข้อมูลวัตถุดิบไม่ตรงกัน", MISSING_STOCK: "ไม่พบสต็อกตรงวันที่กำหนด", MISSING_MASTER: "ขาดข้อมูลหลักวัตถุดิบ", UNKNOWN_PO: "PO ที่รอรับยังเป็น Unknown จึงยังสรุปยอดซื้อไม่ได้", PO_TIMING: "ยังไม่ยืนยันว่ารับ PO ทันก่อนช่วง Forecast", INVALID_POLICY: "วันจัดส่ง วันสำรอง หรือ MOQ ยังไม่ถูกต้อง", MISSING_PACK_SIZE: "ยังไม่ยืนยันขนาดหน่วยซื้อ", INSUFFICIENT_HORIZON: "ช่วง Forecast ไม่ครอบคลุมวันจัดส่งและวันสำรอง", SNAPSHOT_LIMITATION: "ยังไม่จำลองหมดอายุ ของเสีย และจังหวะรับสินค้าหรือสต็อกขาดรายวัน",
    };
    const messages = [...new Set(warnings.map(w => `${[w.ingredientSkuId, w.menuSkuId].filter(Boolean).join(" / ")}${w.ingredientSkuId || w.menuSkuId ? ": " : ""}${locale === "th" ? `${thaiChecks[w.code]} (${w.message})` : w.message}`))];
    add(kind, null, code, `${copy("Data check", "ตรวจคุณภาพข้อมูล")}: ${code}`, `${messages.length} ${copy("checks — expand for details", "รายการ — กดดูรายละเอียด")}`, "unavailable", [copy("Review these limitations before acting on the recommendations.", "ตรวจข้อจำกัดเหล่านี้ก่อนนำคำแนะนำไปใช้")], messages);
  }
  return { schemaVersion: "1.0.0", snapshotKey, analysisId: result.analysisId, forecastRunId: result.forecastRunId, inventorySnapshotId: result.inventorySnapshotId, generatedAt: result.generatedAt, asOfDate: result.asOfDate, periodStart: result.periodStart, periodEnd: result.periodEnd, locale, demo: result.sourceType === "demo", cards: mergeAdviceCards([], cards), engineResult: structuredClone(result) };
}
/** Upsert by stable advice ID: repeated prompts/renders never append duplicate cards. */
export function mergeAdviceCards(previous: readonly MessengerAdviceCard[], incoming: readonly MessengerAdviceCard[]) {
  return [...new Map([...previous, ...incoming].map(card => [card.adviceId, card])).values()];
}
export function adviceTopicFromText(input: string): AdviceCardKind | "all" | null {
  return /คุณภาพ|ข้อมูล|quality|data/i.test(input) ? "data_quality" : /เตือน|warning/i.test(input) ? "warning" : /สั่งซื้อ|จัดซื้อ|ซื้อ|reorder|purchas|order|buy/i.test(input) ? "reorder" : /ขาด|shortage/i.test(input) ? "shortage" : /เหลือ|ส่วนเกิน|surplus/i.test(input) ? "surplus" : /สรุป|summary|ทั้งหมด|all/i.test(input) ? "all" : null;
}
