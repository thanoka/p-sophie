"use client";
import { useEffect, useState } from "react";
import { Panel, Select } from "@/components/ui";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";
import { loadStockSnapshot, type StockSnapshot } from "../inventory/data";
import { bangkokDate, validPlanDate, planDay, planPurchase, purchasePlanCsv, type PurchasePlanInput } from "./replenishment";

const emptyFields = { demand: "", lead: "", review: "1", loss: "", safety: "", unavailable: "", pending: "", availableBy: "", pack: "", moq: "", maximum: "" };
type Fields = typeof emptyFields;
type Draft = { input: PurchasePlanInput; name: string };
const number = (s: string) => s.trim() ? Number(s) : Number.NaN;

export function ReplenishmentPlanner() {
  const { language } = useLanguage();
  const c = (en: string, th: string) => language === "th" ? th : en;
  const [today] = useState(() => bangkokDate());
  const [decisionDate, setDecisionDate] = useState(today);
  const [snapshot, setSnapshot] = useState<StockSnapshot | null>(null);
  const [loading, setLoading] = useState(true), [loadError, setLoadError] = useState(false), [reload, setReload] = useState(0);
  const [skuId, setSkuId] = useState("");
  const [fields, setFields] = useState<Fields>({ ...emptyFields });
  const [lossIncluded, setLossIncluded] = useState(false), [confirmed, setConfirmed] = useState(false), [showResult, setShowResult] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]), [added, setAdded] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setLoadError(false); setSnapshot(null); setSkuId(""); setShowResult(false); setConfirmed(false);
    if (!validPlanDate(decisionDate) || decisionDate > today) { setLoading(false); return () => controller.abort(); }
    async function load() {
      try {
        const stock = await loadStockSnapshot(getSupabaseClient(), planDay(decisionDate, -1), true, controller.signal);
        if (stock && (new Set(stock.items.map(i => i.id)).size !== stock.items.length || stock.items.some(i => !i.id || !i.unit || i.closing < 0))) throw Error("Invalid stock snapshot");
        if (!controller.signal.aborted) setSnapshot(stock);
      } catch { if (!controller.signal.aborted) setLoadError(true); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [decisionDate, reload, today]);
  const item = snapshot?.items.find(i => i.id === skuId);
  const setField = (key: keyof Fields, value: string) => { setFields(previous => ({ ...previous, [key]: value })); setConfirmed(false); setShowResult(false); setAdded(false); };
  const lead = number(fields.lead), review = number(fields.review);
  const input: PurchasePlanInput = {
    skuId, unit: item?.unit ?? "", snapshotDate: snapshot?.date ?? "", decisionDate,
    closingStock: item?.closing ?? Number.NaN, unusableStock: number(fields.unavailable), nominalDemand: number(fields.demand),
    demandDays: lead + review, leadDays: lead, reviewDays: review,
    lossIncludedInDemand: lossIncluded, handlingLossPercent: fields.loss.trim() ? number(fields.loss) : null,
    safetyStock: number(fields.safety), pendingQuantity: fields.pending.trim() ? number(fields.pending) : null,
    pendingAvailableBy: fields.availableBy || null, packSize: number(fields.pack), minimumPacks: number(fields.moq),
    maximumStock: fields.maximum.trim() ? number(fields.maximum) : null, managerConfirmed: confirmed,
  };
  const result = showResult ? planPurchase(input) : null;
  const q = (n: number) => new Intl.NumberFormat(language === "th" ? "th-TH" : "en-US", { maximumFractionDigits: 3 }).format(n);
  function savedQuantity(planInput: PurchasePlanInput) { const plan = planPurchase(planInput); return plan.status === "review" ? q(plan.purchaseQuantity) : "—"; }
  function exportDrafts() {
    const url = URL.createObjectURL(new Blob([purchasePlanCsv(drafts)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `purchase-plan-${today}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const numericField = (key: keyof Fields, en: string, th: string, hint?: string, optional = false) => <label className="field" key={key}><span>{c(en, th)}{!optional && " *"}</span><input type="number" min="0" step={key === "lead" || key === "review" || key === "moq" ? "1" : "any"} value={fields[key]} onChange={event => setField(key, event.target.value)} required={!optional} />{hint && <small>{hint}</small>}</label>;
  return <Panel title={c("Purchase planner", "วางแผนสั่งซื้อ")} description={c("Actual closing stock from Supabase + demand and policy reviewed by the manager.", "ใช้ยอดปิดจริงจาก Supabase ร่วมกับความต้องการและนโยบายที่ manager ตรวจแล้ว")}>
    <div className="form-stack panel-form">
      <p>{c("Review after the nightly stock close. The demand you enter must cover lead time plus the next ordering interval. This is a purchase planning tool, not an automatic Live forecast.", "ทบทวนหลังปิดสต็อกทุกคืน ระบุความต้องการให้ครบช่วงเวลารอรับของบวกรอบสั่งครั้งถัดไป เครื่องมือนี้วางแผนสั่งซื้อจากค่าที่ระบุ ยังไม่ใช่พยากรณ์ Live อัตโนมัติ")}</p>
      <div className="field-grid"><label className="field"><span>{c("Purchase decision date (Bangkok)", "วันที่ตัดสินใจสั่งซื้อ (เวลาไทย)")}</span><input type="date" max={today} value={decisionDate} onChange={event => { setDecisionDate(event.target.value); setAdded(false); }} /></label><div><button type="button" className="button" disabled={loading} onClick={() => { setReload(n => n + 1); setConfirmed(false); setShowResult(false); }}>{c("Refresh closing stock", "โหลดสต็อกปิดใหม่")}</button></div></div>
      {decisionDate !== today && <p className="notice warning">{c("Historical plan — this is not today's purchase recommendation.", "แผนย้อนหลัง — ไม่ใช่คำแนะนำสั่งซื้อของวันนี้")}</p>}
      {loading && <p role="status">{c("Loading closing stock…", "กำลังโหลดยอดปิดสต็อก…")}</p>}
      {loadError && <p className="notice warning" role="alert">{c("Closing stock could not be verified. Check access or refresh. No sample data is substituted.", "ตรวจยอดปิดสต็อกไม่ได้ โปรดตรวจสิทธิ์หรือลองโหลดใหม่ ไม่มีการใช้ข้อมูลตัวอย่างแทน")}</p>}
      {!loading && !loadError && !snapshot && <p className="notice warning" role="status">{c("No closing stock is visible before this date. Confirm the nightly stock in Inventory first.", "ไม่พบยอดปิดก่อนวันที่เลือก กรุณายืนยันสต็อกประจำคืนใน Inventory ก่อน")}</p>}
      {snapshot && validPlanDate(decisionDate) && <>
        <p className="notice">{c("Closing stock date", "วันที่ปิดสต็อก")}: <strong>{snapshot.date}</strong> · {snapshot.items.length} SKUs</p>
        {snapshot.date !== planDay(decisionDate, -1) && <p className="notice warning" role="alert">{c("The latest visible snapshot is older than the preceding night. Today's order calculation is blocked until fresh closing stock is available. You can choose the day after this snapshot to review a historical plan.", "ยอดล่าสุดเก่ากว่าคืนก่อนวันตัดสินใจ จึงยังคำนวณยอดสั่งของวันนี้ไม่ได้จนกว่าจะมียอดปิดใหม่ หากต้องการตรวจย้อนหลังให้เลือกวันถัดจากยอดปิดนี้")}</p>}
        <label className="field"><span>{c("Ingredient", "วัตถุดิบ")}</span><Select value={skuId} onChange={event => { setSkuId(event.target.value); setFields({ ...emptyFields }); setLossIncluded(false); setConfirmed(false); setShowResult(false); setAdded(false); }}><option value="">{c("Choose an ingredient", "เลือกวัตถุดิบ")}</option>{snapshot.items.map(stock => <option key={stock.id} value={stock.id}>{stock.name} · {stock.id} · {q(stock.closing)} {stock.unit}</option>)}</Select></label>
      </>}
      {item && <form className="form-stack" onSubmit={event => { event.preventDefault(); setShowResult(true); setAdded(false); }}>
        <p><strong>{item.name}</strong> · {c("Closing stock", "ยอดปิด")}: {q(item.closing)} {item.unit} · {c("Supplier", "ผู้ขาย")}: {item.supplier}</p>
        <p>{c("All quantities below use this ingredient's stock unit", "จำนวนทั้งหมดด้านล่างใช้หน่วยสต็อกวัตถุดิบนี้")}: <strong>{item.unit}</strong>. {c("Enter 0 explicitly where confirmed; a blank means unknown.", "ช่องที่ยืนยันว่าไม่มีให้กรอก 0 ช่องว่างหมายถึงยังไม่ทราบ")}</p>
        <div className="field-grid">{numericField("lead", "Supplier lead time (days)", "เวลารอรับของ (วัน)")}{numericField("review", "Review period (days)", "รอบทบทวนสั่งซื้อ (วัน)", c("1 day is a proposal. Check the supplier's ordering calendar.", "เสนอเริ่มที่ 1 วัน ต้องตรงกับรอบรับคำสั่งซื้อของผู้ขาย"))}</div>
        <p>{c("Demand must cover", "ความต้องการต้องครอบคลุม")}: {Number.isFinite(lead + review) ? lead + review : "—"} {c("days after the closing date. Do not divide weekly forecasts by seven without an agreed daily profile.", "วันหลังวันปิดสต็อก ห้ามหารยอดรายสัปดาห์ด้วย 7 หากยังไม่ยืนยันสัดส่วนรายวัน")}</p>
        <div className="field-grid">{numericField("demand", "Manager-estimated demand for this period", "ความต้องการตลอดช่วงที่ manager ประเมิน")}{numericField("unavailable", "Unavailable stock included in closing balance", "สต็อกใช้ไม่ได้ที่ยังรวมในยอดปิด", c("Do not deduct loss already removed from closing stock again.", "ไม่หักของเสียซ้ำหากหักจากยอดปิดแล้ว"))}</div>
        <label><input type="checkbox" checked={lossIncluded} onChange={event => { setLossIncluded(event.target.checked); setConfirmed(false); setShowResult(false); setAdded(false); }} /> {c("Demand / BOM already includes handling loss", "ความต้องการ / BOM รวม Handling Loss แล้ว")}</label>
        {!lossIncluded && numericField("loss", "Handling loss (% of input)", "Handling Loss (% ของปริมาณตั้งต้น)", c("Requirement = usable demand ÷ (1 − loss rate). Use a measured or manager-approved rate.", "ปริมาณที่ต้องเตรียม = ความต้องการสุทธิ ÷ (1 − อัตราสูญเสีย) ใช้ค่าที่วัดหรือ manager ยืนยัน"))}
        <div className="field-grid">{numericField("safety", "Safety stock (stock units)", "สต็อกสำรอง (หน่วยสต็อก)", c("Add once. If using safety days, convert with an approved daily demand estimate.", "บวกครั้งเดียว หากใช้นโยบายสำรองเป็นวัน ให้แปลงด้วยความต้องการรายวันที่ยืนยันแล้ว"))}{numericField("pending", "Outstanding PO quantity arriving in this period", "ยอด PO ค้างที่จะมาทันช่วงนี้", c("Received is already in stock; exclude it. Confirm partial receipts and cancellations.", "Received อยู่ในสต็อกแล้ว ห้ามนับซ้ำ ตรวจยอดรับบางส่วนและยกเลิกก่อน"))}</div>
        {number(fields.pending) > 0 && <label className="field"><span>{c("Confirmed expected arrival date", "วันที่คาดว่าจะรับที่ยืนยันแล้ว")}</span><input type="date" value={fields.availableBy} onChange={event => setField("availableBy", event.target.value)} required /></label>}
        <div className="field-grid">{numericField("pack", "Stock units per purchase pack", "จำนวนหน่วยสต็อกต่อแพ็กซื้อ")}{numericField("moq", "Minimum order (whole packs)", "ขั้นต่ำสั่งซื้อ (จำนวนแพ็กเต็ม)")}{numericField("maximum", "Storage / freshness limit (optional)", "เพดานเก็บ / ความสด (ถ้ามี)", undefined, true)}</div>
        <label><input type="checkbox" checked={confirmed} onChange={event => { setConfirmed(event.target.checked); setShowResult(false); setAdded(false); }} /> {c("I confirm closing stock, demand dates, loss, safety stock, pending PO balance / arrival date and purchase units for this ingredient.", "ยืนยันยอดปิด ช่วงความต้องการ Loss สต็อกสำรอง PO ค้าง/วันรับ และหน่วยซื้อของวัตถุดิบนี้แล้ว")}</label>
        <button type="submit" className="button primary">{c("Calculate purchase plan", "คำนวณแผนสั่งซื้อ")}</button>
      </form>}
      {result?.status === "blocked" && <div className="notice warning" role="alert"><strong>{c("More information needed", "ยังคำนวณไม่ได้")}</strong><ul>{result.errors.map(error => <li key={error}>{error}</li>)}</ul></div>}
      {result?.status === "review" && <div className="form-stack" role="status">
        <h3>{c("Recommendation for manager review", "ข้อเสนอให้ manager ตรวจ")}: {q(result.purchasePacks)} {c("packs", "แพ็ก")} · {q(result.purchaseQuantity)} {input.unit}</h3>
        <p>{result.start} – {result.end}</p><p>{c("Demand including loss", "ความต้องการรวม Loss")}: {q(result.grossDemand)} + {c("Safety stock", "สต็อกสำรอง")}: {q(input.safetyStock)} − {c("Usable stock", "สต็อกใช้ได้")}: {q(result.usableStock)} − PO: {q(input.pendingQuantity!)} = {q(result.netRequirement)} {input.unit}. {c("Rounded to pack size and MOQ.", "ปัดตามแพ็กและขั้นต่ำแล้ว")}</p>
        <ul>{result.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
        <button className="button" type="button" onClick={() => { setDrafts(previous => [...previous.filter(row => row.input.skuId !== input.skuId || row.input.decisionDate !== input.decisionDate), { input: { ...input }, name: item!.name }]); setAdded(true); }}>{c("Add / update plan list", "เพิ่ม / อัปเดตรายการแผน")}</button>
      </div>}
      {added && <p role="status">{c("Added to this session's plan list.", "เพิ่มในรายการแผนของ session นี้แล้ว")}</p>}
      {drafts.length > 0 && <div className="form-stack"><h3>{c("Plan list", "รายการแผน")}</h3><ul>{drafts.map((row, index) => <li key={`${row.input.skuId}:${row.input.decisionDate}`}>{row.name} · {savedQuantity(row.input)} {row.input.unit} · {row.input.decisionDate} · {c("Snapshot", "ยอดปิด")}: {row.input.snapshotDate} <button type="button" className="button compact" onClick={() => setDrafts(previous => previous.filter((_, i) => i !== index))}>{c("Remove", "นำออก")}</button></li>)}</ul><button className="button" type="button" onClick={exportDrafts}>{c("Download purchase plan CSV", "ดาวน์โหลดแผนสั่งซื้อ CSV")}</button><p>{c("Kept only in this session. Download before leaving. This file is a planning worksheet; no supplier order or database write is made. Recheck stock and PO balance before ordering.", "รายการอยู่เฉพาะ session นี้ ดาวน์โหลดก่อนออกจากหน้า ไฟล์เป็นแผนให้ตรวจ ไม่ได้ส่งคำสั่งซื้อหรือบันทึกฐานข้อมูล ต้องตรวจสต็อกและ PO อีกครั้งก่อนสั่งจริง")}</p></div>}
    </div>
  </Panel>;
}
