# Phase 8 — Supabase Evidence Workflow

จัดทำ 2026-11-24 (Asia/Bangkok) หลัง Commit Audit
`46a3bd22a6e0bd097eac4d0eeaaaba200aff4413`.
เอกสารนี้เป็นขั้นตอนรับหลักฐาน ไม่ได้เปลี่ยน Source Config หรือเปิด Live Forecast

## ขั้นตอนสำหรับผู้ใช้บน Supabase

1. เปิด SQL Editor ของ Project `hgzmglxmismrwvolvrpk` ด้วยบัญชีที่ทีมอนุญาต
2. รันทีละกลุ่มใน
   `frontend/src/features/sophie-ai-experiment/scripts/read-phase8-metadata.sql`
   เก็บผลทั้ง 9 กลุ่ม พร้อม execution role, เวลา, PostgreSQL version และ scope
3. ตรวจชื่อ Tables/Columns/Types/Keys จริงก่อนจับคู่กับ Contract ห้ามเปลี่ยนชื่อบน DB
4. รันทีละกลุ่มใน `read-phase8-generate-checks.sql` หลังตรวจ Metadata แล้ว
   ผลคือ SQL Text; ตรวจแล้วค่อยคัดลอกเฉพาะ SELECT ที่ต้องการไปรันแยก
5. เก็บผล Aggregate พร้อม SQL ต้นทาง, วันที่อ้างอิงและ revision เดียวกัน
   Snapshot ตัวอย่างคือ `2026-11-22`; วันที่ตรวจ readiness คือ `2026-11-24`
6. ให้เจ้าของข้อมูลยืนยัน Business Rules ในตารางด้านล่าง ไม่อนุมานจากชื่อ Column/Label
7. ตรวจซ้ำผ่าน Browser Session จริงตามหัวข้อ Auth ด้านล่าง

ไม่รันทั้งชุดเพื่อให้มีการ Execute SQL ที่สร้างให้อัตโนมัติ ไม่เปลี่ยน Role/Claims,
ไม่เพิ่ม anon SELECT และไม่เปลี่ยน RLS/Policies เพื่อให้ Audit ผ่าน

## Checklist: ผล SQL ช่วยปลด Blocker ใด

M = `read-phase8-metadata.sql` กลุ่มที่ระบุ
G = SELECT ที่สร้างจาก `read-phase8-generate-checks.sql` กลุ่มที่ระบุ

| หัวข้อ | ผล SQL ที่ต้องรับ | ข้อมูลเพิ่ม/การทดสอบที่ยังจำเป็น | ปลด Blocker ได้เมื่อ |
| --- | --- | --- | --- |
| POS Primary/Unique Key | M3 types, M4 declared constraints/ordered columns/NOT NULL, M5 index validity, G3 duplicate counts | Logical order-line grain, immutable revision; ตรวจ stable keyset ผ่าน Client จริงแบบ bounded | มี non-null PK/Unique ที่ Contract รองรับและหลักฐาน scope/stability; ไม่ใช้ผล sample อย่างเดียว |
| POS Status/Refund/Net | M3 คอลัมน์จริง, G1 null/numeric profiles, G2 status labels ถ้ามี | เจ้าของยืนยัน completed/cancel/refund/partial refund, sign ของ quantity, Returns table ถ้ามี; เทียบยอดที่คำนวณได้ภายใต้ Auth scope เดียวกัน | มี net definition ที่ตรง Target และประวัติครบ ณ As-of; ค่าที่ไม่รู้ยัง Block |
| Menu/SKU Coverage | M3 catalogue/availability fields, M6 declared FKs, G4 unmatched-reference counts | Expected active menu/SKU ต่อช่วงเวลา, BOM completeness, วันเริ่ม/เลิกขาย, import coverage และ catalogue ผ่าน Auth | ยืนยัน intended scope; Missing ไม่ถูกเติม 0 และไม่ตีความ 1,642 ช่องใน Workbook ว่าเป็น Lost Sales อัตโนมัติ |
| Promotion/Festival Mapping | M2 table discovery, M3 exact columns/types, M6 links, G4 หากประกาศ FK จริง | ต้องครบ menu, promotion, promotion_items, promotion_archive, promo_archive_items, festival_calendar ตามบทบาทของโมเดล; Source table names ต้องมาจากผลจริง | Mapping/links/coverage ผ่าน owner review และ parser/feature tests; ไม่มีการใช้ชื่อ DB ที่เดา |
| Known-on Date | M3 announcement/version candidates, G1 date/type/null profiles | ผู้ยืนยันว่า timestamp ใดหมายถึงรู้แผนนั้นจริง; revision history และ coverage ของแผนที่ยังไม่ประกาศ | ตัด later-known facts ได้โดยไม่สูญเสียประวัติที่จำเป็น; Created/imported time ไม่ถูกแทน known-on เอง |
| Inventory Snapshot Grain | M3 types, M4/M6 grain clues, G5 exact-day groups/duplicates/mixed/missing units | Snapshot ของ ingredient catalogue ทั้งชุดผ่าน Auth, location/lot meaning และ same As-of | วันตรง Forecast และ scope ครบ; duplicate SKU/day ไม่ถูก SUM โดยไม่มีหลักฐาน |
| Unit Conversion | M3 types/columns, G2 unit labels, M6 ถ้ามี conversion table | Conversion factor, unit meaning, reference และ known-on; บาง conversion ต้องเฉพาะ SKU/ความหนาแน่น | หน่วย BOM/master/stock เทียบกันได้จริง ไม่ใช่เพียง label คล้ายกัน |
| Pending Purchase Orders | M3 status/quantity/receipt columns, G1 numeric quality, G2 labels | Ordered/received/cancelled/remaining semantics, historical status+balance as-of, complete scope และ expected receipt timing | รวมเฉพาะ remaining base quantity ที่ยืนยัน; Unknown ไม่ใช่ 0 และ Receipt_Date ไม่ถูกสมมติว่าเป็น expected date |
| Pack Size/MOQ | M3 actual fields/types, G1 numeric/null profiles, G2 unit labels | Base units per purchase pack ราย SKU, purchase-unit/MOQ meaning, effective/known-on reference | Round/MOQ ในหน่วยซื้อที่ถูกต้อง; ไม่ใช้ factor ของ SKU หนึ่งกับอีก SKU โดยไม่มีหลักฐาน |
| Auth/RLS Coverage | M1 role/bypass context, M7 table SELECT, M8 policies, M9 column grants | GET ผ่าน Session จริง, expected RLS-visible catalogue/window และ revision; เทียบ owner/app เฉพาะ scope เดียวกัน | Auth/getUser จริง + policy scope ครบ ไม่ใช่เพียง SQL Editor count หรือ 1-row success |

SQL ไม่เพียงพอจะรับรอง Business Meaning, complete import, historical availability
หรือ expected active catalogue โดยลำพัง แม้ทุก Query จะตอบสำเร็จ
G4 คืนผลเฉพาะ declared public-to-public FKs; หากไม่มี FK ไม่ได้แปลว่าไม่มีความสัมพันธ์
และ unmatched ผ่าน RLS อาจเป็น referenced row ที่ถูกซ่อน ไม่ใช่ physical orphan

## หาก Tables/Columns ที่ต้องใช้ไม่อยู่ในผลชุดแรก

ชุดแรกจงใจไม่เดาชื่อ Returns/Receipt/Conversion/Import tables ใช้ Metadata-only
query นี้ค้นหาชื่อจริงก่อน แล้วให้เจ้าของเลือก Mapping ที่เกี่ยวข้อง:

```sql
SELECT table_schema, table_name, ordinal_position,
       column_name, data_type, udt_name, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name ~* '(return|refund|cancel|receipt|receiv|conversion|pack|unit|lot|location|coverage|import|revision|snapshot)'
ORDER BY table_name, ordinal_position;
```

นี่ไม่ใช่คำสั่งอ่าน Business Rows และไม่รับรองว่าตาราง Candidate มี semantics ที่ต้องการ
หลังยืนยัน Schema แล้วจึงเตรียม read-only query เฉพาะงานพร้อมขอบเขตและข้อจำกัดจำนวน
หากไม่มีข้อมูล historical balance/known-on จริง ให้บันทึกเป็น Missing/Unknown ต่อไป

## การรับและจัดเก็บ Evidence

ใช้ผลเป็น CSV/JSON ขนาดจำกัดพร้อมหัวคอลัมน์ ไม่ส่ง screenshot ที่มี Secret หรือ Raw User Rows
ที่เก็บ local หากต้องการคือ ignored directory `backend/runs/phase8-evidence/`
ไม่ Stage หรือ Commit ชุดข้อมูลจริงโดยอัตโนมัติ

ตัวอย่างแฟ้มส่งกลับ — ไม่ได้สร้างแฟ้มข้อมูลว่างแทนหลักฐานจริง:

```text
00_execution_context.csv
01_columns.csv
02_constraints_and_indexes.csv
03_foreign_keys.csv
04_grants_and_policies_review.md
05_selected_aggregate_profiles.csv
06_auth_read_summary.json
07_business_rules_review.md
08_coverage_and_revision_review.md
09_model_provenance.json
```

ทุกผลควรระบุ: Project, Query/กลุ่มที่รัน, ผู้ยืนยัน/บทบาทเท่าที่มีจริง, เวลาพร้อม timezone,
As-of/history range, scope/store/tenant ตามสิทธิ์, source revision และข้อจำกัด
เวลาที่รัน SQL ไม่ใช่วันแรกที่ข้อมูล/โปรโมชั่นนั้นเป็นที่รู้จัก
หากมีคำสั่ง Error ให้ส่ง error code และข้อความที่ตัด Credentials แล้ว ไม่ลบส่วนที่ไม่ผ่านเงียบ ๆ

ห้ามส่ง Password, JWT, Cookie, connection string, Service Role/Secret Key,
ข้อมูลลูกค้า/พนักงาน/ผู้ติดต่อที่ไม่จำเป็น หรือ actual identity values จาก sample keys
ใช้ Aggregate และชื่อ Column/Constraint แทน Rows/Key values เมื่อทำได้
Policy expressions ให้ทีมตรวจใน SQL Editor และแชร์เฉพาะส่วนที่จำเป็นโดยตัดตัวระบุส่วนตัว

## ต้องตรวจอะไรผ่าน Browser Auth Session

รอบเครื่องมือนี้ขอ `/api/auth/read-access/` โดยไม่มี Browser Cookie ได้ **401**
ไม่ใช่หลักฐานว่าผู้ใช้ใน Browser Logout อยู่ และไม่มีการดึง Cookie/Token ออกมาทดสอบ

1. Login ตามระบบเดิม เปิด Settings → Account และตรวจ Read Access
2. ใช้ same-origin GET ต่อไปนี้จาก Developer Console ของแอปที่ Login แล้ว
   Endpoint ตอบ summary; ห้ามเรียก/พิมพ์ Auth Session/JWT ออกมา:

```javascript
const accessResponse = await fetch('/api/auth/read-access/');
console.log(accessResponse.status, await accessResponse.json());

const inspectResponse = await fetch('/api/forecast-data/preparation/?action=inspect');
console.log(inspectResponse.status, await inspectResponse.json());

const preflightResponse = await fetch('/api/forecast-data/preparation/?action=phase7&mode=live&asOfDate=2026-11-22&historyStart=2026-09-28');
console.log(preflightResponse.status, await preflightResponse.json());
```

3. เก็บ authenticated flag และผลตรงกับ policy reference เป็น boolean เท่านั้น
   เก็บ per-table status/http status/visible count/date extent โดยไม่คัดลอก Tokens
4. บันทึก Success / Empty / Permission / Auth / Connection / Schema แยกกัน
   `200/206 + 1 row` ยืนยันแค่อ่านตัวอย่างได้; Empty ไม่ยืนยันว่าตารางจริงว่าง
5. Refresh แล้วตรวจ Session Restore; หากทดสอบ Logout ด้วยตนเอง Endpoint ที่ป้องกัน
   ต้องคืน 401 แล้ว Login กลับตามปกติ ห้ามเปลี่ยน Policies เพื่อสร้าง negative case
6. ตรวจ Source/As-of/Timezone และข้อมูลที่เห็นว่าเป็น RLS scope เดียวกับหลักฐาน SQL
   min/max วันที่ทั้งตารางไม่ยืนยัน continuous coverage หรือ observed zero-sales weeks
7. Preflight ปัจจุบันต้องยัง Block/422 ด้วย schema/business/cutoff blockers
   การอ่าน 8/8 สำเร็จไม่ทำให้ Live Forecast เปิด หรือทำให้ model cutoff ผ่าน

การอ่านช่วง POS ครบ/Inventory ครบและการตรวจ feature values จาก Live เป็นขั้นตอนถัดไป
หลัง Config ได้รับ reviewed metadata/rules จริงเท่านั้น ปัจจุบัน config เป็น null จึงยัง
หยุดก่อน Bulk Preparation อย่าส่ง readiness flags/Schema JSON จาก Browser เพื่อข้าม gate
ใช้ server-side bounded/keyset reads ที่มีหลักฐาน; ถ้าเกิน budget ต้องวางแผน batch แยก
ไม่ดึง POS ทุกแถวเข้า Browser ในคำขอเดียว

## วิธีรับรอง/ปลด Blocker ใน Code รอบถัดไป

ใช้ Contracts เดิม ไม่สร้าง schema/evidence contract ซ้ำ:

| หลักฐาน | ช่องเดิมที่จะใช้หลัง Review |
| --- | --- |
| SQL types/mapping/PK | `PreparationEvidence.schema`, `keys`, `columnTypes`, `reference` |
| Ordered non-null key proof | `UniqueKeyEvidence.constraintName/constraintType/columns/schemaExportReference/verifiedAt` |
| Snapshot/coverage | `PreparationEvidence.snapshot`, `coverage` |
| Net/status/line identity | `PreparationEvidence.pos` |
| Units/packs/PO | `conversions`, `packs`, `pendingPO` |
| Known-on/training/data availability | `ForecastV4ModelInput.dataPreparation` |

หลักฐานเริ่มเป็น `not_received` → `metadata_reviewed` → `semantics_confirmed` →
`auth_scope_verified` → `validation_passed` → `rollout_review_pending`
นี่คือสถานะใน Checklist ไม่ใช่ Flags ให้ Client ส่งเพื่อเปิดระบบ
ถ้าไม่ครบให้คง Blocker เดิม; ไม่แก้ค่าขาดเป็น 0, ไม่ Fallback ไป Demo และไม่เปิด Live อัตโนมัติ

## งานที่ทำต่อได้โดยไม่ต้องรอทีม

- เตรียมตัวตรวจ Format/ความสอดคล้องของ Evidence ตาม Contracts เดิมด้วยข้อมูล Mock
- ทำ Simulation/Regression และทดสอบ missing/invalid/duplicate/permission cases ด้วย mocks
- เตรียม acceptance cases สำหรับ scope/known-on/units/history โดยไม่แตะ Database
- ตรวจ eligible artifact ที่เจ้าของส่งเพิ่มแบบ hash/metadata ก่อนโหลด
- จัด Training Proposal แยก; ไม่เริ่ม Train หรือแก้ Registry/โมเดลเดิม

งานที่ยังรอ: actual SQL results, business-rule sign-off, fresh Auth scope/coverage,
source revisions/availability และ eligible Live model provenance

## Owner answers received — 2026-11-25 (Asia/Bangkok)

- Confirmed: SKU Closing Stock is the end-of-day balance manually verified by the manager every night before closing. This resolves the stated stock meaning question only; snapshot keys, complete scope, revision/confirmation timing, receipt reconciliation and RLS checks remain separate.
- Not decided: Handling Loss, Safety Stock and Review Period. Owner asked for a recommendation. The proposed policy is recorded under `Owner clarification — 2026-11-25` in `backend/INVENTORY_ADVICE_INTEGRATION_NOTES.md`; no numeric defaults or calculation changes are approved or applied.
- Current-account browser checks passed login, refresh, logout and sample reads of all eight tables. Sample reads do not establish cross-account RLS isolation or write permissions.
- No runtime evidence gate is opened by these documentation updates. Eligible model provenance/cutoff, schema/keys/coverage, POS net/refund semantics and PO/BOM/unit mappings still require the existing evidence workflow.