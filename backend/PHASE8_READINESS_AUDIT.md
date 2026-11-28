# StockSophie — Phase 8 Readiness Audit

วันที่ตรวจ: 2026-11-24 (Asia/Bangkok)
Branch: `feature/atimet-forecast-v4-integration`

## ผล Finalize Phase 7.5

Commit: `2f8b6a330d6db65b3fa917d9d7f9e2346fbd67b4`

`feat(forecast): add Colab parity cleaning and feature validation`

- ตรวจและ Stage แบบระบุ Path เฉพาะ 10 ไฟล์ใหม่ + 9 ไฟล์แก้ของ Phase 7.5
- ตรวจทั้ง Working Diff, Staged Diff, รายการไฟล์และรูปแบบ Secrets ก่อน Commit
- Tests รอบนี้: TypeScript 198 + Python 37 = **235 ผ่าน ไม่มี Skip**
- Typecheck, Production Build และ `pip check` ผ่าน
- Build แยกไว้ใน ignored node_modules cache และคืนเฉพาะ tsconfig include ที่ Next เพิ่มเอง
- ไม่มี Model/Notebook/ZIP/.venv/.env/Generated Runs ใน Commit
- Working Tree สะอาดทันทีหลัง Commit
- เอกสารนี้และ SQL Phase 8 รวม 3 ไฟล์ผ่านการตรวจ Read-only และ Finalize แยก
  ตามคำสั่ง `docs(forecast): add phase 8 Supabase readiness audit`

ไม่ได้เปิด Live Forecast, ฝึกโมเดล, เปลี่ยน Database/Schema/RLS/Policies,
แก้ Login/Navbar, สร้าง PO, Push/Pull/Merge/Cherry-pick หรือลบ Demo/Model เดิม

## ระดับหลักฐานที่ใช้ได้จริง

| หลักฐาน | ยืนยันอะไรได้ | ยืนยันอะไรไม่ได้ |
| --- | --- | --- |
| Phase 7.5 Workbook/Prepared ZIP audit | 310,289 POS; Weekly 5,798 แถวตรง Colab; 50 Features/289,900 ค่าอยู่ใน tolerance; Forecast 4 สัปดาห์/172 แถวตรง Colab; Recursive 8 สัปดาห์ทำงาน | ความพร้อมของข้อมูล Supabase ผ่าน RLS ณ As-of จริง |
| Auth/Repository/Preparation/Advice/History Tests | Contracts, gates, pagination guards, unknown/missing handling และ source isolation | สิทธิ์/Schema/Business Rules จริงจากข้อมูล Mock |
| ผลที่เจ้าของรายงานก่อนหน้า | บัญชีที่ได้รับ Policies เคยอ่าน 8/8 ตาราง อย่างละ 1 แถว HTTP 206 | Coverage ครบ, PK/Unique, ความหมายข้อมูล, เหตุการณ์ที่รู้ ณ As-of |
| คำขอเครื่องมือรอบนี้ | `http://localhost:3000/api/auth/read-access/` ตอบ **401** เมื่อไม่มี Browser Cookie | ไม่ได้พิสูจน์ว่า Browser ของเจ้าของ Logout หรือ Policies ใช้ไม่ได้ |
| Source config ใน Repo | `forecastPreparationEvidence = null`; Raw context/evidence ใน server bridge ยังเป็น null | ไม่อนุญาตเปิด Keyset/Live ด้วยคีย์หรือ Column Mapping ที่เดา |

ไม่มี Supabase/Postgres connector ที่ใช้ได้ใน Session เครื่องมือนี้ และ CLI ไม่แชร์
Browser Session จึงยังไม่ได้รัน SQL บนฐานข้อมูลหรืออ่าน Business Rows ใหม่ด้วย Auth
ไม่ได้ดึง Cookie/Token ออกจาก Browser, ขอ Password/Secret หรือจำลอง Auth Session

## Readiness และแผนปลด Blockers

| หัวข้อ | สถานะ/หลักฐานปัจจุบัน | สิ่งที่ต้องได้จากทีม | เกณฑ์ก่อนปลด Blocker |
| --- | --- | --- | --- |
| POS Primary/Unique Keys | ยังไม่มี SQL constraint export; duplicate-free Workbook ไม่พิสูจน์ DB key | ชื่อ Constraint, ordered key columns, NOT NULL, valid/immediate semantics, logical order-line grain และ immutable revision | Keyset ใช้คีย์ที่มีหลักฐานและเรียงแบบ total order; ไม่เดา datetime+SKU หรือ Invoice+SKU; คง duplicate/concurrent-change/read-budget guards |
| Cancel/Refund/Net Quantity | Workbook และ Prepared POS ไม่มี `status`; Colab ใช้ `INCLUDED_POS_STATUSES=None` | คอลัมน์/ตารางสถานะจริง, ค่าที่หมายถึง completed/cancel/refund, Quantity ก่อน/หลังคืน, partial refund, แหล่ง Returns ถ้าแยกตาราง | Target meaning ตรงกับ Model Contract; refunds/unknown ไม่ถูกนับเป็นขายสุทธิ; ถ้า Rule ไม่ครบให้ Block ไม่ใช่ Raw=Net |
| Promotion/Festival Known-on | Future feature builder พร้อม; ยังไม่มี Live mapping/announcement history | ชื่อตารางจริงทั้ง 6 บทบาท, item/archive links, วันประกาศ/อนุมัติ, version history และ coverage ของแผนที่รู้ ณ As-of | Created/imported timestamp ไม่แทน known-on โดยอัตโนมัติ; ตัด later-known revisions, ตรวจ links และ pre-promo history ครบ; ข้อมูลไม่ทราบไม่แทน event-zero |
| Inventory Snapshot/Unit Conversion | มี exact-day/duplicate/unit guards; ไม่มีผล Live Snapshot ใหม่รอบนี้ | Grain ว่า SKU/day, lot หรือ location; coverage ของ SKU; Base/Purchase units และ Conversion Reference ที่รู้ ณ As-of | ใช้ Snapshot วันเดียวกับ Forecast; ไม่ SUM Closing_Stock ข้ามวัน/ล็อตที่ยังไม่ยืนยัน; Missing/Stale/duplicate/unit mismatch ต้องชัดเจน |
| Pending PO/Pack Size | Engine รองรับ Unknown; ยังไม่ยืนยัน Qty_Base ว่าคือ ordered หรือ remaining | Status mapping, ordered/received/cancelled/remaining meaning, line grain, known-on status/balance, expected receipt, pack conversion/MOQ units | รวมยอดค้างรับเฉพาะ Rule ที่ยืนยัน ณ As-of; Unknown ไม่ใช่ 0; positive PO ต้องมี timing; ไม่สร้าง PO |
| Coverage ตาม Auth/RLS | อดีตเจ้าของอ่าน 8/8 ได้ แต่ไม่มี fresh authenticated coverage audit | Schema/SELECT grants/policies, store/tenant scope, immutable source revision, complete imported period และ expected menu/SKU catalogue | SQL Editor owner count ไม่แทน authenticated app count; 0 แถวอาจถูก RLS ซ่อน; scope ต้องครบโดยไม่ข้ามสิทธิ์ |
| Training Cutoff | Source-derived training-through **2027-05-23** หลังวันที่ Live อ้างอิง **2026-11-24** | Artifact provenance/training manifest หรือ approved existing artifact ที่เหมาะกับวันอ้างอิง | Training และ data availability <= As-of, Transformer/Features/Target/Model hash ถูกต้อง; ห้ามลด cutoff ด้วยการเปลี่ยน label |

คีย์ที่เป็น partial/expression/nullable หรือ index-only ต้องแยกจาก declared non-null
PK/Unique; Repository ปัจจุบันรับหลักฐาน `primary_key`/`unique_constraint` เท่านั้น
ชื่อคอลัมน์ที่ดูเหมือน Status/Pack/Known-on เป็นเพียง Candidate จนกว่าจะยืนยันความหมาย
ดู [PostgreSQL index catalog](https://www.postgresql.org/docs/current/catalog-pg-index.html)

## SQL ที่เตรียมให้รัน

ไม่ได้เขียน SELECT อ้าง Business Column ที่ยังไม่ทราบว่ามีอยู่จริงบนฐานข้อมูล
เริ่มด้วย Catalog แล้วค่อยสร้าง SQL Text จาก Identifier ที่ตรวจพบ ณ เวลารัน

### Stage 1 — ตรวจ Schema/Keys/Permissions ก่อน

ไฟล์: `frontend/src/features/sophie-ai-experiment/scripts/read-phase8-metadata.sql`

มี 9 กลุ่ม SELECT ให้รันแยกใน SQL Editor ที่ทีมอนุญาต:

1. Execution role, bypass flag, PostgreSQL version และ timezone; ไม่แสดง JWT
2. ตารางธุรกิจและการค้นหาชื่อตาราง Promotion/Calendar จริง
3. ชื่อ Columns, Types และ Nullability พร้อม Candidate Hints
4. Declared PK/Unique Constraints, ordered columns, NOT NULL และ validation/deferral
5. Unique Indexes พร้อม partial/expression/validity/included-column distinctions
6. Foreign Keys พร้อม composite-column alignment
7. Effective SELECT capability ของ anon/authenticated — ตรวจเท่านั้น ไม่เพิ่มสิทธิ์
8. SELECT/ALL Policies และ USING expressions เพื่อทีมตรวจใน SQL Editor
9. Column-level SELECT grants

เริ่มรันเฉพาะ Stage 1 ได้ทันที ไม่ต้องรู้ชื่อ Status/Pending/Known-on ล่วงหน้า
ส่งกลับเฉพาะ metadata ที่จำเป็น ไม่ส่ง Credentials, JWT, connection string หรือ User Rows
ถ้าไม่มีสิทธิ์อ่าน Catalog ให้เก็บ Error/ข้อจำกัด และให้เจ้าของที่ได้รับอนุญาตส่ง Export

### Stage 2 — สร้าง SELECT จาก Schema ที่พบจริง

ไฟล์: `frontend/src/features/sophie-ai-experiment/scripts/read-phase8-generate-checks.sql`

มี 5 กลุ่ม SELECT ที่คืน **SQL Text เท่านั้น** ไม่รัน SQL ที่สร้างให้อัตโนมัติ:

1. Column profiles: nulls, numeric/date types, nonfinite/negative/zero counts;
   text date/numeric เป็นเพียง shape review ไม่ cast ค่าที่ผิดรูปแบบ
2. Candidate status/unit dictionaries จำกัด 30 labels; ไม่อนุมาน Business Rules
3. Duplicate counts สำหรับ declared PK/Unique โดยไม่ส่งค่า Key ออกมา
4. FK visibility checks เฉพาะ public-to-public relationships ที่ Catalog ประกาศจริง
5. Exact-day SKU grain ตัวอย่าง `2026-11-22` เฉพาะเมื่อ Catalog พบ `Date`,
   `SKU_ID`, `Base_Unit` และ Date storage ที่รองรับ; ไม่พบให้คืน not-generated

Identifier ทุกตัวใน SQL ที่สร้างใช้ `%I`; literal ใช้ `%L` และ SQL fragments จาก
composite keys มาจาก quoted catalog names ไม่รับข้อความ SQL จากผู้ใช้
ไม่มี SUM ของ Closing_Stock หรือสูตร Pending PO/Net Sales ที่เดาขึ้นเอง
ชื่อตาราง item/archive ที่ยังไม่ยืนยันจะไม่ถูกอ่านข้อมูล; เพิ่ม allowlist หลังตรวจ Stage 1

ให้ตรวจ SQL Text ที่ได้แล้วค่อยคัดลอก SELECT ที่เกี่ยวข้องไปรันแยกทีละกลุ่ม
Aggregate profiles อาจอ่านหลายแถวใน DB แต่ไม่ส่ง Raw POS ทั้งตารางออก Browser
ค่า min/max ของ text ไม่รับรองว่าเป็นวันที่จริง; timestamp ไม่มี timezone ต้องยืนยัน wall time
FK ที่มองไม่เห็นผ่าน RLS อาจเป็น referenced row ที่ถูกซ่อน ไม่ใช่ physical orphan

SQL ผ่านการตรวจแบบ Static: Stage 1 มี 9 Read Statements, Stage 2 มี 5 Read
Statements/11 SELECT Templates; ตรวจ `format()` ทั้ง 14 จุดว่าจำนวน placeholders
ตรงกับ arguments และไม่พบคำสั่งเขียน/DDL/role/session mutation ในส่วน executable
**ยังไม่ได้ทดสอบ Syntax/Execution บน Supabase จริง** เพราะไม่มี DB Session ที่ได้รับสิทธิ์
จึงไม่อ้างว่าผล SQL ผ่านหรือ Schema ตรวจแล้วบนฐานข้อมูล

### ต้องตรวจซ้ำผ่าน Auth/RLS ของแอป

SQL Editor ที่เป็น owner/bypass role อาจเห็นข้อมูลมากกว่าผู้ใช้จริง จึงต้องตรวจผ่าน
Login เดิมโดยไม่เปลี่ยน role/claims หรือเปิด anon SELECT เพิ่ม
RLS ร่วมกับ Grants กำหนดสิทธิ์ ไม่ใช่ดู Grants เพียงอย่างเดียว
อ้างอิง [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)

หลัง Login ปกติ สามารถใช้ same-origin read-only endpoints เดิม:

```javascript
const access = await fetch('/api/auth/read-access/');
console.log(access.status, await access.json());
const preflight = await fetch('/api/forecast-data/preparation/?action=phase7&mode=live&asOfDate=2026-11-22&historyStart=2026-09-28');
console.log(preflight.status, await preflight.json());
```

Cookie ถูกส่งตาม Session ปกติ ห้ามคัดลอก Token เข้ารายงาน คำตอบ Preflight ยังต้อง
เป็น Blocked/422 จนหลักฐานครบ; 401 หมายถึงคำขอนั้นไม่มี Auth ที่ใช้ได้
การอ่านตัวอย่างสำเร็จไม่ปลด constraint/coverage/cutoff blockers อัตโนมัติ

## Training Cutoff: สองแนวทางที่ต้องแยก

### 1. Simulation ด้วยโมเดลเดิม — ทำต่อได้

- เก็บ Artifact SHA `b8c4089c0a2a4d9ff06b3248582dbd4a0b8187e49fe629488bf5653a85d9db65`
  และ Transformer/50 Features/recursive/log1p เดิมครบ
- ใช้ reference As-of **2027-12-26**, run/source label **Simulation/Future Dataset**
- ผลเดิม 8 สัปดาห์/344 แถว และ Parity 4 สัปดาห์เป็นการทดสอบ Reproduction
  ไม่ใช่ผล Live ณ 2026-11-24 หรือหลักฐาน Accuracy ของข้อมูลใหม่
- ถ้าใช้โมเดลที่ฝึกภายหลังมาจำลอง As-of ปี 2026 ต้องระบุว่าเป็น retrospective
  scenario ที่มี future-trained model ไม่ใช่ point-in-time backtest ที่ถูกต้อง
- แยก History/Run ID/Inventory Snapshot ตาม source namespace เดิม

### 2. Live Forecast — ต้องใช้โมเดลที่เหมาะกับวันอ้างอิง

Notebook export ใช้ training weeks ก่อน holdout เริ่ม **2027-05-24**;
Dataset/metadata ตรงกันให้ช่วงสุดท้าย **2027-05-17 ถึง 2027-05-23**, 4,462 แถว
นี่เป็นหลักฐานจาก Source ไม่ใช่ independently signed artifact training manifest
แต่เพียงพอให้บล็อกการอ้างว่า Artifact นี้ฝึกจากข้อมูลที่รู้ก่อนเดือนพฤศจิกายน 2026

แม้ตัด Input หลัง 2026-11-24 ออก ต้นไม้, Imputer medians และ Encoder categories
อาจเรียนรู้จากข้อมูลหลังวันอ้างอิงไปแล้ว จึงยังมี Training Leakage
ห้ามแก้ metadata ให้ cutoff เก่าลงหรือเลื่อน As-of ไปปี 2027 แล้วเรียกว่า Live ปัจจุบัน
สำหรับ Weekly Contract วันที่ complete week ที่เหมาะกับ 2026-11-24 คือ As-of
วันอาทิตย์ **2026-11-22**; Artifact นี้ยังไม่ผ่าน cutoff ของวันนั้นเช่นกัน

ลำดับทางเลือก:

1. ขอทีมตรวจว่ามี **Artifact เดิมที่ได้รับอนุมัติ** ซึ่ง train/data-available-through
   ไม่เกิน As-of หรือมี provenance ที่ตรวจสอบได้แก้ข้อขัดแย้งของ Artifact ปัจจุบันหรือไม่
2. ตรวจ Target Definition, Transformer, Feature Order/Values, Library Versions,
   artifact hash, data availability และ walk-forward evaluation ของ Artifact นั้น
3. เก็บเป็น Model Version ใหม่แยกจากเดิม ไม่เขียนทับ/ลบโมเดล V4 ปัจจุบัน;
   runtime registry ที่ pinned hash ต้องผ่าน review ก่อนรองรับ Artifact ใหม่
4. ถ้าไม่มีโมเดลที่เหมาะสม ให้คง Live Blocked แล้วจัดทำ Training Proposal แยก:
   ข้อมูลที่รู้จริงไม่เกินวันอ้างอิง, temporal split, event known-on, target/net rules
   และ acceptance criteria ต้องให้เจ้าของอนุญาตก่อนเริ่ม Training งานใหม่

รอบนี้ **ไม่มีการ Train ใหม่** และไม่เลือกใช้ Artifact อื่นแทนอย่างเงียบ ๆ

## Phase 8 work plan

| ทำต่อได้ภายในขอบเขตปัจจุบัน | ต้องรอผลจากทีม/สิทธิ์/การอนุมัติอื่น |
| --- | --- |
| เตรียม Schema-first SQL และ Evidence Checklist (เสร็จ) | เจ้าของรัน Metadata SQL หรือให้ authorized DB connection/session |
| ทำ Simulation/Regression ด้วยโมเดลเดิมแบบแยก source | Fresh Auth/RLS coverage และ scope ของข้อมูลจริง |
| เทียบ Metadata ที่ทีมส่งกับ Contract และ reject ambiguous mapping | POS key/line grain, cancel/refund/net semantics |
| เตรียม Parser/Quality/Feature tests จาก schema ที่ยืนยันแล้ว โดยไม่เขียน DB | Context table mappings/announcement revisions/data availability |
| ตรวจ plan สำหรับ history ที่ยาวกว่า 8 สัปดาห์พร้อม budgets | Menu availability, BOM completeness, units, PO balance/pack/receipt rules |
| ตรวจ eligible existing model provenance หากทีมส่งมา | Eligible artifact ก่อน As-of; Training ใหม่ต้องมีคำสั่งแยก |
| จัด Integration acceptance tests และเก็บ Readiness แยกแต่ละ capability | เปิด Live/UI หรือ Production Deployment ต้องผ่าน evidence + actual end-to-end validation |

Acceptance ก่อนเปิด Live: Auth/getUser จริง, key/schema/immutable coverage ยืนยัน,
Target และ context timing ถูกต้อง, same-date inventory/units/PO ตรวจแล้ว,
50 feature values + recursive forecast ตรง, model cutoff/data availability ไม่เกิน
As-of, run/history provenance ชัดเจน และไม่มี Demo fallback หรือ PO side effects

## สิ่งส่งกลับที่ต้องการจากทีม

1. Stage 1 result sets: columns/types, constraints/indexes/FKs, grants/policies,
   PostgreSQL version และ execution-role context
2. Stage 2 aggregates เฉพาะ Query ที่ทีมตรวจแล้ว พร้อม scope/เวลา/as-of/revision
3. Business-rule definitions พร้อมผู้ยืนยันและวันที่ ไม่ใช่เพียงชื่อคอลัมน์
4. ผลผ่าน Auth จริงในแอปและ scope/coverage ที่ได้รับสิทธิ์ ไม่ส่ง Tokens
5. Eligible model provenance/manifest ถ้ามี; ไม่ขอ Secret Keys หรือรหัสผ่าน

ไม่จำเป็นต้องรอให้เปิด Live เพื่อส่งข้อมูลเหล่านี้ และไม่ต้องเปลี่ยน Schema/RLS
เพื่อทำ Read-only audit นี้ ถ้าเข้าถึงไม่ได้ให้รายงานข้อจำกัดแทนการข้ามสิทธิ์
