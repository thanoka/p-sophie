# StockSophie — Sophie AI Suggest & Advice experiment

> **โหมดปัจจุบัน: Shared Mock จากข้อมูลเดิมของเว็บ** — หน้า Forecast, ตารางจัดซื้อ และ Sophie AI อ่านผลวิเคราะห์ส่วนกลางร่วมกัน โดยอ่าน Inventory/BOM จาก DemoProvider เดิม ช่วง 7/14 วันใช้ร่วมกัน ไม่มีการเลือกสถานการณ์แยกในแชทแล้ว ดูวิธีทดสอบและข้อจำกัดปัจจุบันใน [SHARED_MOCK.md](./SHARED_MOCK.md)
>
> เนื้อหาถัดจากนี้เก็บเป็น **บันทึกการตรวจไฟล์และต้นแบบรุ่นก่อน** ข้อความเกี่ยวกับ Mock แยก, ตัวอย่างเริ่มต้น Salmon 6.5 kg, การไม่ใช้ DemoProvider และจำนวนจานในตัวอย่าง ไม่ใช่พฤติกรรมของโหมดปัจจุบัน

ตรวจสอบและสร้างต้นแบบวันที่ 22 พฤศจิกายน 2026 (Asia/Bangkok)

## ปรับ UI ตามตัวอย่างและแยกหน่วยให้ชัด

หน้าตาใหม่ใช้โทนขาว/เทา สรุปสถานการณ์ด้านบน ตามด้วยแท็บของใกล้ขาด/ของเหลือเยอะ/แนะนำเมนู/ใกล้หมดอายุ ปุ่มย่อและปิดกลับไปที่ปุ่มลอยเดิม จำนวนสรุปคำนวณจากข้อมูล ไม่คัดลอกตัวเลข 8/12/6 ในภาพตัวอย่าง

สถานการณ์เริ่มต้นใหม่ **Salmon Fillet**: มีอยู่พร้อมใช้ **6.5 kg**, คาดใช้ **8 kg ใน 7 วัน**, ขาด **1.5 kg**, แนะนำซื้อ **2 kg** ตามแพ็ก 1 kg/ขั้นต่ำ 2 แพ็ก แยกยอดขาดกับยอดซื้อและอธิบายส่วนต่าง **0.5 kg** ปริมาณคาดใช้มาจาก 32 จาน × BOM 0.25 kg/จาน (Mock ไม่ใช่ผลโมเดล)

ยอดมีอยู่คือผลรวมทุกล็อตที่ยังใช้ได้ ณ snapshot; ขยายรายละเอียดเห็นยอดของแต่ละล็อต ส่วนหน้าวันหมดอายุระบุว่าเป็นจำนวนของล็อตเดียว ทุกค่าปริมาณใส่หน่วยของตัวเอง ไม่ใช้ข้อความกำกวม “มี 1 · ต้องใช้ 3 kg”

ข้อมูลยังแยกจาก Inventory ของเว็บและแสดงป้ายชัดเจน ไม่สมมติว่า Salmon Fillet 6.5 kg ในภาพ Inventory เท่ากับยอดรวมทุกล็อตในร้าน โดยข้อมูลเดิมของเว็บมีแซลมอนสองล็อต 6.5 kg และ 8.2 kg ณ snapshot เดิม จึงต้องตรวจทั้งล็อต/วันที่ก่อนเชื่อม

เลือก “ตัวอย่างเดิม” ใน “เลือกสถานการณ์ทดสอบ” เพื่อรันทดสอบค่า 1 kg / 3 kg ตามตารางเก่าด้านล่าง ส่วน “เนยหมด” ใช้ฐานตัวอย่างใหม่แต่ไม่มีเนย การเปลี่ยนสถานการณ์ไม่แก้ fixture เดิม

แท็บของเหลือแสดง มีอยู่ / คาดใช้ในช่วงเวลา / คาดเหลือ พร้อมหน่วยทุกช่อง เมนูแสดงครบทุกส่วนประกอบและให้เปิดดูจำนวนจานในแผนรวม; ตัวเลขทำเมนูเดียวสูงสุดแสดงแยกและห้ามนำมาบวกกัน แถบของขาดระบุเป็นสัดส่วนสต็อกต่อความต้องการ ไม่ใช้เปรียบเทียบ kg กับหน่วยอื่นหรืออ้างว่าเป็นระดับความรุนแรง

## ผลตรวจไฟล์และระบบที่มีอยู่จริง

| ตำแหน่ง | ผลตรวจ / สถานะ |
| --- | --- |
| `frontend/package.json`, `src/app/` | Next.js + React + TypeScript, static export; มีหน้า Home, Forecast, Inventory, Menu, Waste, Promotions, Settings |
| `frontend/src/features/intelligence/forecast.tsx` | หน้า Forecast ใช้งาน UI/ตัวกรอง/ส่งออก CSV ได้ แต่ยอดจาก `src/data/demo.json` เป็น fixture ไม่ได้เรียกโมเดล |
| `frontend/src/data/demo.json` | มี ingredient master, stock batches/expiry, menu recipes (BOM), forecast ตัวอย่าง |
| `frontend/src/components/demo-provider.tsx` | เก็บการแก้ข้อมูลตัวอย่างใน browser localStorage (`stocksophie-demo-v1`) ไม่ใช่ฐานข้อมูลจริง |
| `frontend/src/lib/demo.ts` | มีสูตร onHand, restockQuantity, costing และ CSV export ใช้ต่อในงานหลักได้ แต่ยึดวันที่ demo.asOf และไม่ใช่ adapter ผล Notebook |
| `frontend/src/components/sophie-ai-button.tsx` และ CSS คู่กัน | ปุ่มวงกลม `public/meals/girl.png` ขยายข้อความไปทางซ้าย อยู่ global root layout; ก่อนงานนี้ยังไม่มีแชท |
| `backend/src/.gitkeep`, `backend/tests/.gitkeep`, `backend/README.md` | Backend เป็น placeholder ไม่มี API/server/การเชื่อม DB ที่นำมาใช้งานได้ |
| Forecast API / inference service / chat API | ไม่พบใน source ของโปรเจกต์ |

พบไฟล์ต่อไปนี้จากการค้นแบบอ่านอย่างเดียวใน `Downloads`, `Documents`, `Desktop` (ไม่ได้ค้นทุกไดรฟ์):

| ไฟล์จริงใน `C:\Users\atime\Downloads\` | สิ่งที่ตรวจพบ |
| --- | --- |
| `StockSophie_Data_Prep_V4_Loss_Tuning_WalkForward.ipynb` | โค้ดเตรียมข้อมูล/ฝึกโมเดล/บันทึก ZIP, `joblib.dump(final_model, ...)` |
| `StockSophie_Future_Forecast_Suggest_Advice_V4.ipynb` | โหลด ZIP โมเดลและ prepared data ผ่าน Colab upload; recursive forecast 1–8 สัปดาห์, คูณ BOM/handling loss และคำแนะนำซื้อ |
| `stocksophie_v4_loss_tuning.zip` | มี `global_v4_loss_model.joblib` จริง ขนาด 468,816 bytes และ `model_info.json`: selected_variant `Log_L2`, target transform `log1p`, loss `regression`, 50 features |
| `stocksophie_prepared_v4.zip` | มี weekly sales และ sheets เช่น `03_sku.csv`, `09_menu.csv`, `10_bom.csv`, `11_sku_master.csv` |
| `stocksophie_future_forecast_advice.zip` | มี `forecast_output.csv`, `forecast_future_weekly.csv`, `ingredient_demand_weekly.csv`, `suggest_advice.csv`, `run_manifest.json` ครบ |

ยืนยันว่ามีโมเดลแบบ serialized อยู่ใน ZIP โดยอ่านรายชื่อ entry เท่านั้น ไม่ได้โหลด joblib, ฝึกโมเดล, รัน Notebook หรือตรวจความแม่นยำใหม่ การมีไฟล์ไม่ได้ยืนยันว่า environment ปัจจุบันโหลดโมเดลได้สำเร็จ

Manifest ผลรอบที่พบ: forecast 4 สัปดาห์, stock as of `2027-12-26`, forecast `2027-12-27` ถึง `2028-01-23`, model `Log_L2` เป็นข้อมูลสถานการณ์จำลองจากประวัติอนาคต ไม่ใช่ stock ร้าน ณ วันปัจจุบัน และคนละช่วงกับหน้าเว็บเดิม (`2026-06-30`) จึงไม่ควรนำมาผสมโดยไม่ตรวจ snapshot

ข้อจำกัดเดิมที่พบใน Notebook/manifest: stock snapshot ไม่ reconcile expiry/lot แบบ real time; BOM ที่ขาดหรือหน่วยไม่ตรงอาจทำให้ demand ต่ำกว่าจริง; horizon ที่สั้นกว่าระยะ cover มีการ extrapolate จากสัปดาห์ท้าย; ข้อมูล promotion/festival ต้องครบและทราบก่อนพยากรณ์ การประเมินโมเดลระบุ expanding walk-forward 4 folds และยังไม่ได้ประเมิน holdout 20% สุดท้าย ไม่ใช่หลักฐานความแม่นยำแบบ multi-week ในระบบจริง

## สิ่งที่สร้างในต้นแบบ

- `SophieChatDemo.tsx`: floating chat ทุกหน้า, เปิด/ปิดจากปุ่มเดิม, Escape ปิดและคืน focus, quick topics, พิมพ์ข้อความแบบจับ keyword ไทย/อังกฤษ; ยังไม่มี LLM
- `NotificationCards.tsx`: การ์ดรวม shortage, surplus, expiry batches, purchase detail, แผนเมนู และตอบรับ/ปฏิเสธแยกชุดจัดซื้อกับชุดแผนเมนู
- `mockData.ts`: stock/ล็อตหมดอายุ/BOM/forecast จำลองแยกจากข้อมูลเว็บเดิม
- `adviceEngine.ts`: วิเคราะห์ค่าที่รับเข้ามา ไม่ได้สร้าง Forecast ใหม่
- `adviceEngine.test.ts`: ทดสอบสูตรและข้อจำกัดทางวัตถุดิบ
- `sophie-demo.module.css`: รูปแบบแชทแบบ Messenger เหนือปุ่มและแถบเมนู พร้อม scroll ภายใน

ใช้ TSX/TypeScript ให้เข้ากับโปรเจกต์ แทน JSX ที่เสนอไว้ รายการการ์ดรวมในไฟล์เดียวเพื่อไม่แยกโค้ดที่ยังเล็กเกินจำเป็น

การเปลี่ยนไฟล์เดิมเฉพาะงานรอบนี้: `frontend/src/components/sophie-ai-button.tsx` เพิ่ม state เปิด/ปิดและ mount แชท ใช้ภาพ/CSS ปุ่มเดิม ไม่มี route ใหม่หรือ dependency เพิ่ม; root layout ที่ mount ปุ่มไว้แล้วไม่ต้องแก้เพิ่ม

ไม่เรียก fetch/API, ไม่เขียน localStorage, ไม่เรียก update ของ DemoProvider, ไม่สร้าง Order/PO, ไม่แก้ backend/Notebook/CSV/model/ZIP เดิม ข้อมูลตอบรับอยู่ใน React memory; เปลี่ยนหน้าแบบ client navigation แล้วยังอยู่, reload หรือเปลี่ยนสถานการณ์ล้างข้อมูลตอบรับ ปิด/เปิดแชทไม่ล้างข้อมูล

## กฎของการทดลองและขอบเขต

1. ใช้วันอ้างอิงคงที่ `2026-11-22` และ Forecast จำลอง 7 วัน ไม่ใช้เวลาจริงของเครื่อง
2. Stock ใช้ได้ = ผลรวมล็อตที่ไม่หมดอายุ ณ snapshot; วันหมดอายุถือว่ายังใช้ได้ในวันนั้น ล็อตติดลบ/ซ้ำ/unknown ingredient ถือว่าข้อมูลผิด ไม่ใช้ล็อตหมดอายุในแผน
3. Demand = forecast plates × BOM quantity รวมทุกเมนูในหน่วยฐานเดียวกัน สูตรที่ซ้ำ ingredient จะรวมก่อนคำนวณ; ถ้า BOM ระบุไม่ครบ/ไม่มี ingredient/หน่วยไม่ตรง จะงดเมนูนั้น; ถ้ากระทบเมนูใน Forecast จะระงับการเสนอจัดซื้อและแผนผลิตทั้งหมด
4. Shortage ใช้อัตราเฉลี่ยต่อวัน × (Lead + Review + Safety) − stock; demo ไม่มี inbound PO. สั่งเป็นจำนวนแพ็กเต็มและไม่น้อยกว่า MOQ. ถ้าช่วง Forecast สั้นกว่า cover จะไม่เสนอซื้อ ไม่ extrapolate เงียบ ๆ
5. Surplus ใช้เกณฑ์ทดลอง stock > 2 × demand 7 วัน; ไม่ใช่ output class ของ LightGBM หรือกฎธุรกิจที่ยืนยันแล้ว
6. Expiry alert รวมล็อตที่เหลือ 0–3 วัน ตัดล็อตหมดอายุออก แสดงคำแนะนำใช้ FEFO แต่ยังไม่จัดสรรการหยิบแต่ละล็อตอัตโนมัติ
7. จำนวน “ทำเดี่ยวได้” = floor(min(stock ของส่วนประกอบ / quantity ต่อจาน)) ทุก ingredient; จำนวนนี้เป็นทางเลือก ทำทุกเมนูพร้อมกันตามเพดานนี้ไม่ได้
8. แผนผลิตเพิ่ม: กัน demand ทั้งช่วงก่อน หัก stock ที่ใช้ร่วมกันแบบลำดับเมนู แล้วจำกัดเมนูละ 10 จาน ไม่มีเพิ่ม stock จากการซื้อที่ยังไม่เกิดขึ้น; เป็น greedy plan ที่ตรวจ feasibility ไม่ใช่ optimization หรือการรับประกันกำไร
9. แผนใช้สำหรับปรุงวันนี้ (ล็อตต้องยังใช้ได้ ณ snapshot). ยังไม่จำลอง spoilage ระหว่างช่วง Forecast, วันรับของจริง, shelf life หลังแปรรูป, holding stock, yield หรือ handling loss. ห้ามเรียกว่าเป็นคำแนะนำ production/purchasing ที่ผ่านการ validate กับร้านจริง

## เปิดและทดสอบ

```powershell
cd C:\Users\atime\p-sophie\frontend
npm run dev
```

เปิด `http://localhost:3000` (หรือ port ที่ Next แจ้ง หาก 3000 มีผู้ใช้แล้ว) กดปุ่ม Sophie AI มุมขวาล่าง หน้าอื่น ๆ ใช้ปุ่มเดียวกัน ไม่ต้องเปิด backend

| สิ่งที่ลอง | ผลที่ควรเห็น |
| --- | --- |
| ภาพรวม | เสี่ยงขาด 1 รายการ, surplus 2 รายการ, expiry 2 ล็อต ในสถานการณ์ปกติ |
| จัดซื้อ | แซลมอน stock ใช้ได้ 1 kg, demand 3 kg, ขาด 2 kg, เสนอ 2 แพ็ก × 1 kg; expired salmon 9 kg ไม่นับ |
| ใกล้หมดอายุ | แซลมอน SAL-01 และผักรวม VEG-01 พร้อมวันหมดอายุ; ไม่แสดง SAL-EXPIRED เป็นของใช้ได้ |
| เมนู | ทำเดี่ยว: แซลมอน 4 / ผักย่าง 40 / มันฝรั่งอบ 30 จาน; ในแผนรวมหลัง reserve: 0 / 10 / 1 จาน ตามลำดับ |
| ขยาย BOM | เห็นทุก ingredient พร้อม quantity/จาน, stock ก่อน, จำนวนใช้ และคงเหลือหลังจัดแผน |
| เปลี่ยนเป็น “เนยหมด” | เมนูทั้งสามทำได้ 0 จาน แม้ผักและมันฝรั่งยังเหลือ |
| รับคำแนะนำ / ปฏิเสธ / เปลี่ยนคำตอบ | สถานะเปลี่ยนในแชท พร้อมข้อความจำลอง; inventory/PO เดิมไม่เปลี่ยน |
| พิมพ์ “เมนู”, “จัดซื้อ”, “ของเหลือ”, “หมดอายุ” | เปิดการ์ดหัวข้อนั้น; ข้อความที่ไม่รู้จักแนะนำหัวข้อที่รองรับ ไม่แต่งคำตอบเหมือน LLM |
| ปิดแล้วเปิด / Escape | ปิดได้, Escape คืน focus ปุ่ม, เปิดใหม่ยังมีสถานะเดิม |
| เปลี่ยนหน้า / reload | ปุ่มอยู่ทุกหน้า; reload คืน Mock และสถานะเริ่มต้น |

ตรวจโค้ดและ build:

```powershell
npm run typecheck
npm run build
```

รัน unit tests โดยไม่เพิ่ม package:

```powershell
$testOutput = Join-Path $env:TEMP 'stocksophie-ai-engine-tests'
& .\node_modules\.bin\tsc.cmd src/features/intelligence/sophie-ai-experiment/adviceEngine.test.ts --outDir $testOutput --module commonjs --moduleResolution node --target ES2020 --esModuleInterop --skipLibCheck
if ($LASTEXITCODE -eq 0) { node (Join-Path $testOutput 'adviceEngine.test.js') }
```

## ทางเชื่อม Forecast จริงในอนาคต — ใช้ผลเดิมก่อน

เริ่มจาก read-only adapter ของ CSV ผล Notebook รอบเดิม ไม่ต้องฝึก/สร้าง Forecast ใหม่ และไม่โหลด joblib ใน browser ขั้นนี้ยังไม่ได้ implement adapter/API

| แหล่งที่อ่านตรวจแล้ว | ฟิลด์สำคัญ / งานที่ต้องทำ |
| --- | --- |
| future ZIP: `forecast_future_weekly.csv` | `week_start,menu_id,horizon_wk,forecast_qty` และ promo/festival flags; ใช้ข้อมูล menu demand รายสัปดาห์ |
| future ZIP: `ingredient_demand_weekly.csv` | `week_start,horizon_wk,ingredient_sku_id,demand_base_units`; มี handling loss จาก Notebook แล้ว อย่าคูณ loss ซ้ำ |
| future ZIP: `suggest_advice.csv` | stock/demand cover, lead/review/safety, buy/base units, pack conversion, MOQ-rounded quantity, `status,reason`; รองรับ `REVIEW_ORDER`, `STOCK_OK`, `CHECK_STOCK`, `CHECK_MASTER` อย่าแปลงค่าที่ขาดเป็นศูนย์ |
| future ZIP: `forecast_output.csv` | `quartile,menu_id,forecast_qty,weeks_covered`; เป็นยอดพยากรณ์รวมและ quartile ไม่ใช่ข้อมูล accuracy |
| model ZIP: `forecast_output.csv` | ชื่อซ้ำ แต่มี `actual_qty,absolute_error` เพิ่ม เป็นผลประเมินคนละชนิด ต้องแยก run/source ไม่อ่านสลับกัน |
| `run_manifest.json` | model variant, run cutoff/horizon/known limitations; ต้องมี run ID/checksum/source version และ reject stale/mismatched snapshots |
| prepared ZIP: `sheets/10_bom.csv` | `menu_sku_id,ingredient_sku_id,quantity,uom,...`; ตรวจ BOM ครบทั้งเมนู, version, หน่วย, duplicated mappings และ menu activity |
| prepared ZIP: `sheets/11_sku_master.csv` | buy/base units, multiplier, handling loss, lead/review/safety, MOQ, shelf-life assumptions; normalize/convert หน่วยด้วยตารางที่รับรองเท่านั้น |
| prepared ZIP: `sheets/03_sku.csv` | stock snapshot + `fifo_batch_id,fifo_receipt_date,fifo_expiry_date`; FIFO fields ใน stock row ไม่รับประกันว่าครอบคลุมล็อตคงเหลือทุกล็อต ต้องขอ inventory lot ledger ปัจจุบันสำหรับ expiry/FEFO |

สิ่งที่ยังต้องสร้าง/เตรียม:

- SKU/menu mapping ระหว่าง ID จาก Notebook กับ frontend (frontend ปัจจุบันใช้ id เช่น `salmon`, `grilled-veg` ไม่สมมติว่าตรงกับของจริง)
- Validation schema ที่ปฏิเสธข้อมูลไม่ครบ/NaN/หน่วยผิด, ตรวจ total demand ทุก BOM, snapshot freshness และผลรอบเดียวกันทั้งหมด
- Read-only endpoint/ไฟล์ snapshot แยกของการทดลอง (เช่น `GET /api/sophie-experiment/snapshot` เป็นข้อเสนอเท่านั้น) หรือ prebuilt static JSON ที่ผ่าน validation เพื่อคง static export; Next config ปัจจุบันเป็น `output: "export"` จึงไม่ควรใส่ runtime API ลงใน frontend โดยไม่เปลี่ยนสถาปัตยกรรม
- Batch inventory ที่ใช้ได้จริง/expiry, stock reservations, inbound ที่ยืนยันและ receipt date, daily consumption/FEFO simulation ตลอด horizon, shelf-life/yield/loss/food safety rules, ราคาต้นทุนและหน่วยซื้อ
- รักษา Notebook/model เดิมเป็น read-only; ถ้าต้องรัน inference ภายหลัง ให้แยก Python service/job พร้อม dependency versions, trusted model source, `model_info.json` feature order/transform และ regression validation ก่อนเชื่อม
- Manager auth/roles, immutable recommendation/run IDs, rejection reason, audit log, idempotent decision endpoint และสถานะหมดอายุของคำแนะนำ หากต้องการเก็บการตัดสินใจจริงในอนาคต; ต้องแยก approval กับการสร้าง PO และให้ review PO ต่างหาก
- LLM เป็นส่วนเสริมสำหรับเรียบเรียง/อธิบายข้อมูลที่ engine คำนวณแล้ว ไม่ให้ LLM เดาจำนวน stock/BOM/PO

## ผลตรวจต้นแบบรอบนี้

- TypeScript ผ่าน; production static build ผ่าน
- Engine tests ผ่าน: expiry, shortage/MOQ, shared ingredients, forecast reservation, BOM ขาด/หน่วยผิด/บรรทัดซ้ำ, invalid/duplicate batches และไม่แก้ input
- Browser desktop: เปิดแชทจาก Home, แผน BOM, ตอบรับและเปลี่ยนเป็นปฏิเสธ, เปลี่ยนสถานการณ์เนยหมดแล้วทุกเมนู 0 จาน, พิมพ์ “จัดซื้อ”, ปฏิเสธชุดจัดซื้อ, Escape ปิด, เปลี่ยนไป Forecast แล้วยังเปิดแชทได้, reload คืนค่าเริ่มต้น
- ภาพหน้า Forecast พร้อมแชทและตัวเลขแยกหน่วย: `screenshots/sophie-chat-quantities.jpg`
- ยังไม่ได้ทดสอบบนอุปกรณ์มือถือจริง หรือโหลดโมเดล/รัน inference

## ตรวจความคงเดิมของไฟล์สำคัญ

SHA-256 ก่อน/หลังงาน (ไม่ได้แตก/แก้ ZIP):

| ไฟล์ใน Downloads | SHA-256 |
| --- | --- |
| `stocksophie_v4_loss_tuning.zip` | `B2EB8524B1895326652CE7F94D43D4B9046013C33898F1A4CDD8AAC66802CD0D` |
| `StockSophie_Data_Prep_V4_Loss_Tuning_WalkForward.ipynb` | `A68755E0103A2DAFC2FFC8D52E042E6657C08E70EA4697B1841D6EACADFEB3A2` |
| `StockSophie_Future_Forecast_Suggest_Advice_V4.ipynb` | `42E72F355CD2FF9537A32C9C1F0FADA8E0271F247D122F6C86E283AC1DBAE5EA` |

ถอนเฉพาะการทดลอง: เอา import/render `SophieChatDemo` และ open/close state ออกจาก `components/sophie-ai-button.tsx` คืนปุ่มเป็น UI เดิม ส่วนไฟล์ใน experiment ไม่ได้ถูกอ้างจากระบบอื่น ไม่มี migration/data cleanup ที่ต้องทำ
