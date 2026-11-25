# Phase 8 — Model Artifact Readiness & Live Training Proposal

สถานะ: **ข้อเสนอเท่านั้น ยังไม่อนุมัติ Training และไม่ได้เริ่ม Train**
วันที่ตรวจ: 2026-11-24 (Asia/Bangkok)
Audit commit: `46a3bd22a6e0bd097eac4d0eeaaaba200aff4413`

## Artifact ที่ตรวจพบแบบ Read-only

ขอบเขตค้นหา: Project และ StockSophie/model candidates ใน Downloads โดยไม่ไล่
credentials, dependencies, generated runs หรือเครื่อง/Cloud/Drive ของผู้อื่น
ไม่อ้างว่าได้สำรวจ Artifact ทุกเครื่องหรือใน Colab/Drive ที่ไม่ได้เชื่อมต่อ

| ตำแหน่ง | ผลตรวจ |
| --- | --- |
| Downloads `stocksophie_v4_loss_tuning.zip` → `global_v4_loss_model.joblib` | 468,816 bytes; SHA-256 ตรง Artifact ที่อนุมัติ |
| `tmp/forecast-v4-inspect/stocksophie_v4_loss_tuning/global_v4_loss_model.joblib` | สำเนา Hash เดียวกัน; model_info ตรงกับใน ZIP |
| `stocksophie_prepared_v4.zip` | Prepared data/context ไม่มี Model Artifact อื่น |
| `stocksophie_future_forecast_advice.zip` | ผล Forecast/Advice ไม่มี Model Artifact อื่น |

พบ **2 สำเนา แต่มี 1 unique model hash**:

`b8c4089c0a2a4d9ff06b3248582dbd4a0b8187e49fe629488bf5653a85d9db65`

โหลดเฉพาะ approved hash ด้วย Loader เดิมสำเร็จ Pipeline/Feature Order ตรง 50 คอลัมน์,
Variant `Log_L2`, transform `log1p` ไม่ได้ unpickle Artifact ที่ไม่ผ่านการยืนยัน
Serving runtime: Python 3.12.14, LightGBM 4.6.0, sklearn 1.6.1; ไม่อ้างว่า Python/
ทุก package ของ Colab ขณะ Train มี version เดียวกัน เพราะไม่มี manifest ยืนยันครบ

หลักฐานรอบนี้เก็บใน ignored `backend/runs/phase8-model-readiness/`:
`artifact_inventory.json`, `inference_report.json`, manifest และ Forecast CSV
ไม่มี Model/ZIP/Generated Results ถูก Stage หรือ Commit

## Training Cutoff ที่มีหลักฐาน และข้อจำกัด

อ่าน Data Prep Notebook cells 15/19, Dataset และ `model_info.json` ที่ตรงกันได้ว่า:

- Last training week start: **2027-05-17**
- Training data through: **2027-05-23**
- Holdout start: **2027-05-24**
- Derived training rows: **4,462**
- Data availability/known-on ของ source: **ยังไม่มีหลักฐานยืนยัน**

เป็น source-derived evidence ที่สอดคล้องกัน ไม่ใช่ independently signed training
manifest ที่ฝังใน Artifact จึงยังต้องขอ provenance จากเจ้าของก่อน Live deployment
ห้ามใช้ความไม่ครบของ manifest เป็นเหตุให้สมมติ cutoff เก่าลง

ณ **2026-11-24** และ Weekly Contract As-of **2026-11-22**, Artifact ที่พบไม่ผ่าน
cutoff เพราะ training data มีวันที่หลังวันอ้างอิง การลบแถวอนาคตออกจาก Input ใหม่
ไม่ลบข้อมูลที่ Trees/Imputer/Encoder เรียนรู้ไปแล้ว

**ยังไม่พบ Existing Artifact ที่ยืนยันว่าใช้ Live ณ 2026-11-24 ได้ในขอบเขตที่ค้นหา**
สำเนาอีกไฟล์ไม่ได้เป็นโมเดลเวอร์ชันก่อนหน้า เพราะ Hash เดียวกัน
ถ้าเจ้าของมี Artifact อื่น ให้ตรวจ manifest/hash/target/50 features/data availability
ก่อนประเมิน eligibility และโหลด ไม่สลับโมเดลให้เอง

## Simulation Readiness

ทดสอบโมเดลจริงซ้ำรอบนี้ 1 สัปดาห์: **43 แถว**, As-of **2027-12-26**,
origin `historical_simulation`, เทียบ Colab ได้ max/mean absolute error **0/0**
ที่ความละเอียด CSV 3 ตำแหน่ง ไม่ได้ Train ใหม่

ผล Phase 7.5 ที่มี Source Hash ตรงเดิม: Weekly 5,798 แถว, 50 Features ตรง tolerance,
Recursive 8 สัปดาห์/344 แถว และ 4 สัปดาห์แรก/172 แถวตรง Colab
สัปดาห์ 5–8 ไม่มี supplied Colab reference; ไม่อ้าง accuracy ของ Live จาก Parity นี้

ใช้โมเดลเดิมทำ explicit Simulation/Future Dataset ต่อได้โดยรักษา Demo/Simulation/
Live namespace และ History แยกกัน ถ้าจำลองปี 2026 ด้วย future-trained model นี้
ต้องเรียกว่า retrospective scenario ไม่ใช่ valid point-in-time backtest

## Training Proposal แยก — ยังไม่เริ่ม

ลำดับแรกให้ทีมตรวจ eligible existing artifact ก่อน ข้อเสนอต่อไปนี้ใช้เมื่อไม่มีโมเดล
ที่เหมาะสม และต้องได้รับคำสั่งอนุญาต Training แยกจาก Audit นี้

### 1. ต้องตกลง Target และวันอ้างอิงก่อน

- Business reference: 2026-11-24; complete-week As-of ตาม Contract ปัจจุบัน:
  **2026-11-22**; timezone Asia/Bangkok
- แยก training-data-through, model-built-at, forecast decision time,
  forecast As-of, data availability และ simulation date ไม่ใช้แทนกัน
- Gate ปัจจุบันกำหนด data availability ไม่เกิน As-of; ถ้าข้อมูลเข้าช้า ต้องมี
  point-in-time revision หรือทบทวน Contract ในงานแยก ไม่ขยับเวลาให้ผ่านเอง
- ยืนยัน Target ว่าเป็น raw/gross หรือ completed-net quantity ตามกฎ Cancel/Refund
  และ partial refunds; Colab `INCLUDED_POS_STATUSES=None` ไม่ใช่ Live rule
- หากเปลี่ยน target meaning ต้องบันทึกเป็น Model Version/การประเมินใหม่ ไม่ถือว่า
  เพียงมี 50 Features เหมือนเดิมแล้วใช้ผลเก่าแทนกันได้

### 2. Data Freeze และสิทธิ์

- ใช้ authenticated read-only repository กับ reviewed Schema/PK/line grain
- Immutable source revision, import coverage, tenant/store/RLS scope และ active
  menu/SKU catalogue ต้องยืนยันจากเจ้าของ
- ตัดอนาคตตาม event time และ known-on/revision ที่เหมาะสม; ห้ามใช้แผน/ผลขายปี 2027
  ซึ่งยังไม่ทราบในเวลาตัดสินใจปี 2026 เพื่อให้โมเดลดูแม่นขึ้น
- ใช้ full weeks; Missing/invalid ต้องมีเหตุผล ไม่เติม missing week เป็น 0
- History ยาวพอต่อ lag 8 และสี่สัปดาห์เต็มก่อน Promotion ที่เกี่ยวข้อง รวมถึง
  cold-start/retired menu policy ที่ทีมยืนยัน; ระบุ row/page budgets และ batch plan
- Inventory/BOM/PO/pack validation เป็นเกณฑ์ Advice แยกจากความถูกต้องของ Target

### 3. Training/Validation Design ที่เสนอให้อนุมัติ

- คงตระกูล LightGBM V4 และ ordered feature contract เดิมเท่าที่ target/schema รองรับ
  ใช้ feature builder เดิมเป็นฐาน ไม่แก้ Model/Notebook ต้นฉบับ
- Fit Imputer/Encoder ภายใน training fold เท่านั้น ไม่ Fit จากข้อมูลทั้งช่วงก่อนแบ่ง
- Expanding walk-forward validation และ untouched temporal holdout ต้องอยู่ก่อน
  data cutoff; กำหนดชุดและเกณฑ์ก่อนเลือก Model/Loss
- ทดสอบ horizon 1–8 แบบ Recursive โดยใช้ prediction ในสัปดาห์ถัดไป ไม่ใช้ actual
  future sales ระหว่าง multi-week evaluation
- ประเมิน MAE, WAPE เมื่อ denominator มีความหมาย, bias และ underforecast แยก horizon
  พร้อม baseline เช่น recent/seasonal naive; ให้เจ้าของกำหนด acceptance thresholds
  ก่อนเริ่ม ไม่แต่งตัวเลขเป้าหรืออ้างผลที่ยังไม่ได้ทดสอบ
- ตรวจ 50 feature values/order, categorical/NaN treatment, target inverse,
  future leakage และ isolated Forecast→Advice→History contracts

### 4. Artifact Release ที่ต้องส่งมอบหลัง Training ที่ได้รับอนุมัติเท่านั้น

- โมเดลใหม่แยกชื่อ/Hash/Model Version พร้อม fitted Pipeline ทั้งชุด
- Manifest: source snapshot/scope, target/status rules reference, training/validation/
  holdout periods, data availability, built-at, package versions, feature order และ metrics
- จัดเก็บ Artifact นอก Git ตามนโยบายทีม ไม่ลบ/เขียนทับ approved V4 ปัจจุบัน
- Registry ที่ pinned hash ต้องผ่าน Review แยกก่อนรองรับ Artifact ใหม่
- Test inference/temporal eligibility/feature parity ด้วยข้อมูลที่ยืนยัน แล้วทำ
  actual authenticated end-to-end validation; ไม่เปิดหน้า Forecast เป็น Live ทันที

## Approval Gate ของข้อเสนอนี้

| ต้องยืนยัน | สถานะปัจจุบัน |
| --- | --- |
| Target/cancel/refund/net semantics | รอเจ้าของข้อมูล |
| SQL schema/keys/coverage/known-on evidence | รอผลตาม Evidence Workflow |
| Eligible existing model provenance | ยังไม่พบในไฟล์ที่ตรวจ; รอข้อมูลเพิ่มถ้ามี |
| Training scope/window/evaluation thresholds | เป็นข้อเสนอ ยังไม่อนุมัติ |
| อนุญาตเริ่ม Train | **ยังไม่มี — ห้ามเริ่มอัตโนมัติ** |
| อนุญาต Live rollout | **ยังไม่มี — คง Blocked** |

สิ่งที่ทำแล้วรอบนี้คืออ่าน Hash/Metadata, โหลดและ Predict ด้วย approved model เดิม
เท่านั้น ไม่มี fit, model export ใหม่, DB writes, Schema/RLS changes หรือ Live enable
