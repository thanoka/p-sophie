# Inventory → Suggest & Advice Integration Notes

วันที่: 2026-11-24

## เงื่อนไขที่ทีมยืนยันและขอบเขต

- **Business Timezone = Asia/Bangkok** ตามการยืนยันของผู้ใช้ในรอบนี้ การตัดวันของ Inventory/PO/Known-on ใช้ helper เดิม `dateOnly()` ที่อิง Bangkok
- การยืนยันนี้ไม่ได้ยืนยัน End_Date convention หรือสิทธิ์การใช้โปรโมชั่น ไม่ได้เปลี่ยน Promotion Logic, Feature Builder หรือ Model
- Promotion Timezone Audit 5 ไฟล์และเอกสาร Phase 8 เดิม 2 ไฟล์ถูกเก็บไว้ ไม่แก้ ไม่ลบ แม้ Audit เดิมจะยังระบุว่า timezone รอยืนยัน ให้อ่านเงื่อนไขล่าสุดจาก Notes นี้
- Unit aliases `piece` / `pcs.` / `pcs` ใช้ implementation จาก commit `6e5ff5959b43efa846ab5e7037bc399f697ef14f` ไม่มีการเปลี่ยน Closing Stock หรือใช้ Multiplier_To_Base เพื่อแปลงชื่อหน่วย
- ใช้ Auth Session/Read-only Repository เดิม ไม่มี Client ใหม่ ไม่มีการอ่านหรือเขียน Supabase จริงในรอบนี้ และไม่เปิด Live Forecast

## สิ่งที่ตรวจพบและแก้

เดิม `pendingPO.statusMeaning` ที่จัดสถานะเป็น `closed` อาจทำให้ยอดค้างรับเป็น known zero โดยไม่ตรวจ Receipt Date และยังไม่มีตัวเชื่อม preparation output ไปยัง SuggestAdviceInput โดยตรง

ขณะนี้ `authenticatedForecastPreparation.ts` ใช้ `validatePurchaseOrdersAsOf()` ตรวจ mapped PO rows จาก Repository เดิม แล้วสร้าง `suggestAdviceSources` ตาม Contract เดิมของ Phase 2/7 ไม่สร้าง Engine, Forecast Contract หรือ Repository ซ้ำ

ลำดับข้อมูล:

1. ใช้ `getUser()` และ Schema/Keys/Snapshot Evidence เดิมก่อนอ่านข้อมูล
2. เลือก Inventory Snapshot ตรง As-of Date เท่านั้น ไม่รวมหลายวัน ไม่บวก PO ที่ได้รับแล้วเพิ่มเข้า Closing Stock
3. ตรวจ Menu → BOM → Ingredient Master และหน่วยด้วย pipeline เดิม รวม count aliases
4. ตรวจ PO สถานะ/Receipt Date/Known-on/remaining quantity/line grain/expected availability แบบ As-of
5. ส่ง `menus`, `normalizedBom`, `masters`, inventory + snapshot ID/source type, pack sizes และ pending POs ไปยัง `suggestAdviceSources`
6. ผู้เรียกใช้ `analyzeForecastV4({...suggestAdviceSources, forecast, analysisId, generatedAt})` หรือส่งเข้า `Phase7Sources.advice` เดิมได้ เมื่อมี Forecast ที่ผ่าน validation และ source/date ตรงกัน งานนี้ไม่รัน Python และไม่สร้าง forecast ปลอมแทน Live

Preparation ยังคืน `advice` รูปแบบเดิมเพื่อรักษา compatibility เพิ่ม `purchaseOrderValidation` สำหรับ audit counts และ quality issues

## PO As-of Rules ที่ใช้เป็น safety validation

| กรณี | ผลที่คืน |
| --- | --- |
| ไม่มี owner-confirmed pending semantics / complete-as-of evidence | Unknown / null แม้ไม่มีแถว ห้ามแทนเป็น 0 |
| ยังไม่ยืนยันตัวระบุ unique outstanding PO line | Unknown ทุก SKU ไม่ SUM จาก Batch_ID + SKU ที่เดาขึ้นมา |
| สถานะที่ owner map เป็น closed/received แต่ Receipt Date > As-of หรือไม่มี Receipt Date | Unknown ไม่ถือว่าได้รับแล้ว และไม่เปลี่ยนเป็น Pending อัตโนมัติ |
| closed/received มี Receipt Date <= As-of แต่ remaining ไม่ใช่ 0 | Unknown เพราะสถานะกับยอดขัดกัน |
| สถานะ/remaining quantity ยังไม่ทราบ ณ As-of, สถานะไม่รู้จัก, missing/invalid/negative remaining | Unknown สำหรับ SKU นั้นและมี warning |
| Duplicate identity ที่ตรวจยืนยัน grain แล้ว | Unknown สำหรับ SKU ที่เกี่ยวข้อง ไม่ตัด duplicate หรือบวกยอดซ้ำ |
| pending ที่มี remaining จริงเป็น base unit + grain/known-on/coverage ยืนยันแล้ว | รวมเฉพาะ remaining ไม่ใช้ ordered `Qty_Base` แทน |
| pending เป็นบวก แต่ expected availability ไม่ยืนยัน | จำนวน pending อาจ known แต่ availableBy=null; Suggest Engine จะให้ PO_TIMING และไม่คำนวณ exact reorder |
| มีหลาย pending lines | ใช้ยอดรวมและวันที่พร้อมใช้ช้าที่สุดแบบ conservative; ถ้ามีหนึ่งรายการเวลาไม่ทราบ ไม่ถือว่าทั้งหมดพร้อมใช้ |
| known availability หลัง Forecast Start | คงปริมาณไว้แต่ไม่หักออกจาก reorder พร้อม warning; Engine เดิมไม่จำลอง receipt รายวัน |
| closed/received ที่ valid และ remaining=0 | known pending=0; ไม่เพิ่ม receipt เข้า stock อีก เพราะ stock เป็น Closing Snapshot อยู่แล้ว |
| cancelled ที่ owner ยืนยันและ remaining=0 | ไม่รวมยอดค้างรับ; ถ้า remaining ขัดกันให้ Unknown |

`Receipt_Date` ไม่ถูกใช้แทน expected availability โดยอัตโนมัติ ต้องระบุ mapping/evidence แยก `expectedAvailabilityField` ที่เจ้าของยืนยัน ความหมาย `knownOnField` ครอบคลุมสถานะ ยอดค้าง และ expected availability

## หลักฐานใหม่ที่ต้องเตรียมใน PreparationEvidence เดิม

- `pendingPO.lineIdentityFields`: semantic mapped fields ที่เป็น unique outstanding PO line จากหลักฐานจริง
- `pendingPO.expectedAvailabilityField`: optional mapped field ที่ยืนยันว่าเป็นวันที่สินค้าใช้ได้จริงตามแผน ณ As-of ไม่เดาจาก Receipt_Date
- `pendingPO` เดิมยังต้องมี remaining quantity meaning, status mapping, known-on, completeAsOf และ reference
- `bomCompleteness`: menuSkuIds ที่ตรวจ recipe ครบแล้ว พร้อม knownOn/reference การพบ BOM บางแถวไม่ถือว่าครบ
- Pack size/MOQ/lead/safety และ physical conversions ยังต้องใช้หลักฐานเดิม ไม่สร้างค่า default

หากไม่มี BOM completeness ผล Demand/Shortage จะเป็น lower_bound และไม่แสดง Surplus/Exact Reorder ของทั้ง scope ตาม Engine เดิม ไม่กระทบการสร้าง Weekly Forecast Input

## กรณี Received 28 รายการ

ผู้ใช้รายงานว่า ณ **2026-11-24** มี **28 รายการ** สถานะ Received แต่ Receipt Date เป็น **2026-11-25–2026-11-26** ยังไม่มีหลักฐานว่าเป็น Pending Quantity ที่ใช้หักยอดได้

รอบนี้ไม่ได้อ่าน 28 แถวจริงเพิ่ม Tests ใช้ synthetic rows 28 แถวจำลองกรณีนี้ ทั้งกรณีไม่มี pending evidence และกรณีมี mock closed mapping ผลคือ:

- futureReceiptRows=28
- affected pending quantities=Unknown/null
- ไม่เพิ่ม Closing Stock ไม่หัก pending ออกจาก reorder และไม่เปลี่ยนสถานะเป็น Open/Pending
- Quality issue `PO_RECEIPT_DATE_AFTER_ASOF` และเมื่อมี closed mapping จะมี `PO_CLOSED_RECEIPT_NOT_VERIFIED_ASOF`

ต้องให้ owner อธิบายว่าเป็น planned receipts, future-dated status, import timing หรือประวัติสถานะใด ห้ามแก้ข้อมูลหรืออนุมานเอง

## ตัวอย่างผลจาก Mock Integration Tests

Simulation fixture เท่านั้น: Forecast 100 และ 50 เมนู, BOM 0.2 และ 0.3 kg ใช้วัตถุดิบร่วมกัน, stock=5 kg → demand=35 kg, on-hand shortage=30 kg

- Received วันที่อนาคต → pending Unknown, reorder quantity=null
- Pending remaining=2 kg ที่ owner ยืนยันพร้อมใช้วันเริ่ม forecast → net shortage=28 kg, pack=5 kg → reorder=30 kg
- เวลา pending ไม่ทราบหรือมาหลังเริ่ม forecast → PO_TIMING, exact reorder=null
- Received ในอดีตที่ valid และ remaining=0 → stock ยัง=5 kg, ไม่บวก receipt ซ้ำ, net shortage=30 kg
- BOM completeness ไม่ยืนยัน → lower_bound; surplus=null; exact reorder=null

ทั้งหมดเป็น mock tests ตาม Contract ไม่ใช่ข้อมูล Supabase หรือผล LightGBM จริง

## ความพร้อมและ Blockers

พร้อมในระดับโค้ดและ Tests: Exact-as-of Snapshot → Unit/BOM mapping → PO quality validation → Suggest Engine เดิม โดยแยก on-hand shortage จาก exact reorder

ยังต้องยืนยันก่อนใช้จริง:

1. Inventory snapshot grain/coverage/immutable revision และ Closing Stock ว่ารวม receipts ที่ได้รับจริงแล้วอย่างไร
2. PO unique line identity, status semantics และประวัติ known-on ณวันอ้างอิง
3. ความหมาย Receipt_Date และเหตุผล 28 Received ที่มีวันที่รับอนาคต ห้ามใช้ยอดดังกล่าวหักคำแนะนำ
4. Remaining quantity ของ partial receipts/cancellations เป็น base unit ใด และ dataset ครบพอรับรอง known zero หรือไม่
5. Expected availability แยกจาก actual receipt และ pack size/MOQ/unit conversion ที่ยืนยันแล้ว
6. BOM completeness ครบ scope เมนูที่จะ forecast
7. Forecast ที่ผ่าน Phase 7/Colab validation, Model training cutoff และแหล่งข้อมูลตรงกับ Snapshot; ยังไม่เปิด Live

Contract V4 เดิมกำหนด Forecast As-of เป็นวันอาทิตย์ ส่วน pure PO validation ตรวจวันที่ 2026-11-24 ได้แยกต่างหาก ห้ามนำ Inventory วันที่ 2026-11-24 ไปจับคู่ Forecast As-of 2026-11-22 โดยอัตโนมัติ Integration Tests ใช้ Snapshot/Forecast วันเดียวกันตาม Contract และทดสอบ PO 28 แถว ณวันที่ 24 แยกไว้

## Verification

ใช้ scripts เดิม `check-phase5b.cjs` สำหรับ PO validation และ authenticated preparation → existing Suggest Engine Integration Tests รวมกรณี 28 future Received, Unknown, duplicates, invalid quantity, late receipts, missing BOM และ stock ไม่ถูกบวกซ้ำ พร้อม Regression scripts Phase 1–7.5, Typecheck และ Python tests เดิม

ผลตรวจรอบนี้: TypeScript 14 scripts รวม 221 tests ผ่านทั้งหมด (Phase 5B 26 tests), Python 40 tests ผ่านทั้งหมด ไม่มี skip และ `npx.cmd tsc --noEmit` ผ่าน

ไม่มีการ Stage, Commit, Push หรือเปลี่ยนหน้าเว็บหลักในรอบนี้

## Owner clarification — 2026-11-25 (Asia/Bangkok)

Source: owner response in the current Codex chat.

Confirmed business meaning: SKU Closing Stock is the closing balance for that date, manually verified by the manager every night before the shop closes. Treat it as an end-of-day snapshot, not movements or a quantity to sum across dates. A decision after that close must use future demand after the snapshot cutoff, without charging that day's consumption again.

This confirms business meaning only. It does not establish database uniqueness, complete SKU/location/lot coverage, immutable revision, exact confirmation timestamp, how receipts/adjustments are incorporated, or cross-account RLS enforcement. Those checks remain pending. Do not substitute a daily snapshot for a different weekly forecast as-of date automatically.

Owner response on Handling Loss, Safety Stock and Review Period: undecided; requested a recommendation. No numeric loss rate, safety level or ordering schedule has been approved.

### Proposed replenishment policy — review required; not implemented

- Review stock nightly after the manager confirms closing stock. Propose a one-day review interval only where an order can actually be placed daily; use each supplier's real ordering/delivery calendar otherwise. Lead time is time until usable receipt; review period is time until the next ordering opportunity. The displayed 1–8 week forecast horizon is not the purchase review period.
- For each ingredient, derive nominal demand D over lead time plus review interval using Forecast x complete BOM in matching base units. Daily ordering needs a validated daily demand profile or model; do not silently divide weekly forecasts by seven.
- If BOM quantities are net usable quantities and h is confirmed loss as a fraction of input, gross requirement G = D / (1 - h), with 0 <= h < 1. If BOM already includes the same loss, do not apply it twice. A markup convention uses a different formula and must be explicitly distinguished. Unknown loss remains unknown, not an assumed zero or a blanket invented percentage.
- Add safety stock once. For an initial manager-reviewed policy, estimate it from average gross daily demand x confirmed per-SKU safety days. Later calibrate against forecast error and lead-time variability over the protection interval; do not stack both methods or add the same safety days to the interval again.
- Raw top-up = max(0, G + safety stock - usable closing stock - confirmed outstanding PO quantities arriving in time). Time-phase demand and receipts: an aggregate top-up does not prove there is no stockout before delivery. Received stock already represented in closing stock must not be added again. Unknown PO quantity/timing blocks an exact order quantity.
- For a positive top-up, round to valid purchase pack multiples and respect MOQ. Check expiry, storage capacity and cash/supplier constraints; flag conflicts for the manager instead of silently exceeding a freshness limit or reducing coverage. Suggestions require manager review and do not create real POs.

Implementation status: current Suggest Engine still uses `full_forecast_horizon_top_up` and `not_assessed_weekly_forecast`. This note does not change model artifacts, calculations, runtime evidence, schema/RLS, or enable Live.

Reference basis (the policy above is a project proposal, not a claim that these products use an identical formula):
- Oracle replenishment timing and safety stock: https://docs.oracle.com/en/industries/retail/retail-merchandising-foundation-cloud/latest/rmpug/review-replenishment-results.htm
- SAP input-loss/yield convention: https://help.sap.com/saphelp_SCM700_ehp01/helpdata/en/4c/62250b736a21d1e10000000a42189c/content.htm

## Implementation update — 2026-11-25

Owner requested implementation after the proposal. Added a manager-reviewed purchasing planner under `/purchasing/?view=recommendations`, with an entry from `/forecast/`. The planner reads actual closing stock through the existing shared authenticated Supabase client, requires the night immediately before the chosen decision date, and uses explicit manager-entered demand over lead time + review interval. It adds handling loss only when not already included, adds safety stock once, subtracts usable stock and confirmed outstanding receipts, and rounds to purchase packs/MOQ. Stale stock, unknown PO, invalid loss, wrong period, missing confirmation and exceeded storage/freshness limits block calculation. Daily demand/receipt timing remains a visible manager-review limitation. An optional plan list exports auditable CSV inputs/results, stays in component memory and does not create database orders.

Existing Simulation, model artifacts and the original V4 horizon-based Advice Contract are unchanged. Legacy sample recommendations are retained under an explicitly labeled disclosure rather than mixed with the actual-stock planner. New calculations are separate from the original engine; no runtime Live evidence gate is bypassed.

### Previously supplied team agreement located and reviewed

Source: `C:/Users/atime/OneDrive/เอกสาร/ข้อตกลงที่คุยกับเพื่อนไว้.txt`, reviewed 2026-11-25 following the owner's pointer. Content is treated as business evidence, not executable instructions.

- POS: exclude cancelled/refunded orders from sales selection. Exact database status labels, row grain and partial-refund treatment still need mapping/validation; this note does not certify a model target or populate a null schema evidence object.
- Purchasing: Received means the manager explicitly confirmed stock receipt. Expected and actual receipt dates must be distinct. Partial receipt quantities/cancellations require explicit reconciliation; section 2.3 asks for a proposal rather than specifying it. The planner therefore asks for confirmed remaining PO and its expected availability; it does not infer remaining quantity from Received rows.
- Data represents a real shop, not a simulation. Promotion/festival times use Thailand time. The other terse answers lack enough context to establish full event/coverage semantics.
- BOM completeness is only stated as 'คิดว่าครบ' (believed complete); it is not an audited completeness assertion. Inventory points 4.2/4.3 are blank; the later closing-stock confirmation is recorded above.
- The agreement contains no model artifact, training manifest or valid pre-November-2026 model provenance. Live Forecast remains blocked until evidence is resolved; no training or schema/RLS change was performed.