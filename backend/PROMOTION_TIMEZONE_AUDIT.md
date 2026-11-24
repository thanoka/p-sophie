# Promotion End_Date / POS Timestamp Audit

ตรวจวันที่ 2026-11-24 — diagnostic เท่านั้น ยังไม่อนุมัติ Business Timezone และไม่เปลี่ยน Live Forecast

## หลักฐานและขอบเขต

ผล Supabase ที่ผู้ใช้ส่งมา: POS ผูก Promotion_ID จำนวน **1,495 แถว** มีวันที่ขาย Bangkok เป็นวันถัดจาก End_Date ทั้งหมด แต่เมื่อเทียบวันที่ UTC มี `still_within_end_date_in_utc=1495`, `after_end_date_in_utc=0`; เวลาขาย Bangkok 00:02:53–05:51:58

รอบนี้ไม่ได้รัน SQL หรืออ่าน POS จริงซ้ำ และไม่ได้รับข้อมูลรายแถว/คีย์จริงมาเพิ่ม Tests ใช้ข้อมูลสังเคราะห์ 1,495 timestamp ในช่วงเวลาเดียวกันเพื่อจำลองความต่างของวัน ไม่ได้ยืนยัน Coverage ของ Supabase ขึ้นใหม่

## พฤติกรรมที่พบในโค้ดเดิม

| ส่วน | การตีความเดิม | ข้อจำกัด |
| --- | --- | --- |
| `supabaseDataAdapter.ts` — `dateOnly()` | Date/timestamp ที่มี offset ถูกแปลงเป็นวันที่ Asia/Bangkok; string YYYY-MM-DD คงวันที่เดิม; timestamp ไม่มี offset สมมติ +07:00 | เป็นพฤติกรรมโค้ดเดิม ไม่ใช่หลักฐานรับรอง timezone ธุรกิจของ Promotion |
| `calendarEvent()` / `contextFeatures()` | End_Date เป็น calendar label; ช่วงทับสัปดาห์ใช้ `startDate <= weekEnd && endDate >= weekStart` แบบ inclusive | ไม่ได้ตรวจว่าการใช้ Promotion_ID ของ POS แต่ละรายการถูกต้องตามเวลาโปรโมชั่น |
| `saleRecord()` / `weeklySales()` | POS ถูกจัดเป็นวัน Bangkok แล้วรวมจันทร์–อาทิตย์; ไม่ตัด POS เพราะ Promotion_ID อยู่นอกช่วงโปรโมชั่น | ห้ามลบ 1,495 แถวจาก Target โดยอาศัย Audit นี้ |
| `supabaseForecastRepository.ts` — `dateFilters()` | timestamptz ใช้ขอบเขตวัน +07:00; timestamp ไม่มี timezone ใช้ local wall time; date ใช้ gte/lte | ต้องยืนยันชนิด SQL และความหมายของเวลาต้นทาง ไม่ใช่ดู timezone ของ SQL Editor อย่างเดียว |
| Backend `cleaning.py` — `parse_dates()` | offset-aware Z/±HH:MM แปลงเป็น Bangkok แล้วถอด timezone; naive คง wall time; date-only ไม่ถูกเลื่อนวัน | การจัดกลุ่ม Backend ปัจจุบันอิง Bangkok เช่นเดียวกับ Frontend สำหรับรูปแบบที่ทดสอบ |
| Backend `preparation.py` — `audit_contexts()` | Live context dates ถูก parse/normalize; Known-on กรองแยกตาม As-of Date | Known-on ผ่านไม่ได้แปลว่า End_Date business timezone ผ่าน |
| Colab Data Prep Notebook, cell 4 | `pd.to_datetime(..., dayfirst=True, format="mixed", errors="coerce")` และ Excel dates; ไม่มี explicit tz_convert Bangkok ใน parser นี้ | ข้อมูล naive เดิมไม่มีหลักฐาน timezone; สำหรับ Z timestamp แบบเดียวกัน pandas คง UTC แต่ Backend แปลงวันเป็น Bangkok |
| `notebook_features.py` / Future Forecast Notebook | `pd.to_datetime(...).dt.normalize()` สำหรับวันโปรโมชั่น; overlap inclusive และนับวันรวม End_Date | ใช้ schedule + menu mapping สร้าง features ไม่ใช่ยอด redeemed POS และไม่อนุญาตเพิ่มวันสิ้นสุดเอง |

Notebook ต้นฉบับสองไฟล์ใน Downloads ถูกอ่านเท่านั้น ไม่ถูกแก้ เช่นเดียวกับ static feature builder และ Model Artifact

## Validation ที่เพิ่ม

`frontend/src/features/sophie-ai-experiment/promotionTimezoneValidation.ts` เพิ่ม `auditPromotionEndDates([{soldAt, endDate}, ...])`:

- End_Date ต้องเป็นวันที่จริงรูปแบบ YYYY-MM-DD เท่านั้น และเก็บค่าเดิมตลอด ไม่มี timezone conversion หรือเพิ่มวัน
- POS ต้องเป็น instant ที่มี offset ชัดเจน หรือ valid Date object; string ไม่มี offset ให้ `TIMESTAMP_OFFSET_REQUIRED` โดยไม่ใช้ค่า default ของเครื่องหรือ Bangkok
- เปรียบเทียบ calendar date กับ End_Date ที่ไม่เปลี่ยนภายใต้สอง **candidate** คือ UTC และ Asia/Bangkok; ใช้ inclusive `saleDate <= endDate` เพื่อเทียบกับ Colab พร้อมระบุ convention
- รายงานจำนวนแถว compared/not comparable, on-or-before/after แต่ละ candidate, จำนวน disagreement และ sourceIndex ของ input ไม่สร้างหรือเดา POS unique key
- `onOrBeforeEndDate` ตรวจเฉพาะขอบเขตสิ้นสุด ไม่ยืนยัน Start_Date, สิทธิ์เมนู, Promotion_ID mapping, Known-on หรือ eligibility ทั้งหมด
- คืน `businessVerdict="blocked"`, `selectedBusinessTimezone=null`, `PROMOTION_BUSINESS_TIMEZONE_NOT_CONFIRMED` และ `PROMOTION_END_INCLUSIVITY_NOT_CONFIRMED` เสมอ ฟังก์ชันนี้ยังไม่ใช่ production readiness gate และไม่มีทางอนุมัติ Live
- ไม่มี Supabase request, ไม่มีการตัดแถวจริงหรือเปลี่ยน Forecast/Feature/Repository เดิม ไม่มี silent fallback

ตัวอย่าง instant สังเคราะห์: End_Date=2026-11-22, POS=2026-11-22T17:02:53Z → UTC saleDate=2026-11-22 (on-or-before) / Bangkok saleDate=2026-11-23 (after) ผลเป็น disagreement ไม่ใช่ข้อสรุปว่าธุรกรรมผิด

## ทางเลือกที่ต้องให้ทีมยืนยันก่อนพัฒนา Live

| ทางเลือก | ผลต่อ 1,495 แถวตามผลที่ส่งมา | ผลกระทบที่ต้องตรวจ |
| --- | --- | --- |
| Calendar End_Date อิง Bangkok แบบรวมวันสิ้นสุด | Date comparison บอกว่าเกิน End_Date | ต้องถามเจ้าของว่าเป็นการบันทึกย้อนหลัง, redemption delay หรือข้อผิดปกติใด; ไม่ลบ POS และไม่ขยายวันเอง |
| Calendar End_Date อิง UTC แบบรวมวันสิ้นสุด | Date comparison ยังอยู่ภายในวันสิ้นสุด | ถ้าเฉพาะ promotion ใช้ UTC แต่ Sales Weeks ใช้ Bangkok ต้องกำหนดการทับของ actual instant windows กับสัปดาห์ Bangkok ใหม่อย่างชัดเจน; จะใช้ day-only overlap เดิมแทนโดยอัตโนมัติไม่ได้ |
| เปลี่ยนทั้ง Business Calendar และ Sales Weeks เป็น UTC | อยู่ภายในวันสิ้นสุด UTC และบางรายการย้ายวัน/สัปดาห์ | เปลี่ยน Weekly Target, lag/rolling, pre-promo baseline, Known-on/As-of boundary และ feature values; ต้องทำ parity audit ใหม่ ไม่สลับ global timezone เพื่อแก้เฉพาะเคสนี้ |

ทุกทางเลือกต้องมีเอกสารจาก owner ว่า End_Date inclusive/exclusive, timezone และเวลาใดถือว่าสิ้นสุดจริง และความหมายของ Order_DateTime (เวลาขาย/ชำระ/บันทึก) หากมี operating-day cutoff ต้องยืนยันเป็นกฎต่างหาก ไม่มีการตั้ง grace day ให้อัตโนมัติ

## Feature Parity และสิ่งที่ยัง Block

1. ยังไม่ยืนยัน Business Timezone และ End_Date convention ของ Promotion จาก owner
2. ต้องยืนยัน SQL types ของ POS.Order_DateTime / Promotion.End_Date และ timezone/offset ก่อน import; timestamp without time zone ต้องรู้ต้นทาง ไม่เติม offset จากการคาดเดา
3. ผล UTC ที่ผ่านทั้ง 1,495 แถวเป็นหลักฐานความสอดคล้องทางเทคนิค แต่ยังใช้เป็นกฎธุรกิจไม่ได้ ต้องตรวจรายการใกล้ขอบเวลาเพิ่มเติมด้วยสิทธิ์ Auth เดิมแบบจำกัดจำนวน
4. ต้องให้ owner แยก timezone ของโปรโมชั่นกับ timezone ของ Sales Week ว่าเหมือนกันหรือไม่ รวมถึง Known-on/Data Availability Date และขอบเขต As-of
5. ถ้าเปลี่ยนการจัดสัปดาห์ ต้องเทียบ Weekly Dataset และ **ค่า** ทั้ง 50 features กับข้อมูลต้นทางที่มี timezone ยืนยันแล้ว: sales lags/rolling, promo active counts/days, days-until/since-end, pre-promo average และ recursive output อาจเปลี่ยน
6. หากแก้แค่ POS-versus-promotion eligibility check โดยไม่เปลี่ยนวันขาย/ตาราง schedule/การรวมยอด Feature Builder เดิมจะยังไม่เปลี่ยน แต่ยังห้ามเรียกว่า business validation ผ่าน
7. Offline parity ที่ผ่านสำหรับ prepared ZIP เดิมไม่ยืนยัน timezone parity สำหรับ raw timestamptz ชุดใหม่; การปรับ End_Date +1 จะเปลี่ยน promo days และอาจทำให้โปรโมชั่นไปทับสัปดาห์ถัดไป จึงไม่ทำ
8. Blockers Live อื่นจาก Phase 8 รวมถึง training cutoff ของโมเดลเดิมยังคงอยู่ Audit นี้ไม่ปลดหรือเปิด Live

## Tests / วิธีรัน

จาก `frontend/`:

```powershell
node src/features/sophie-ai-experiment/scripts/check-promotion-timezone.cjs
npx.cmd tsc --noEmit
```

จาก project root:

```powershell
& '.\backend\.venv\Scripts\python.exe' -m unittest discover -s backend/tests
```

TS audit 8 tests ครอบคลุมผลสังเคราะห์ 1,495 แถว, timestamp หลาย offset, Date object, midnight, fraction seconds, invalid/missing date, offset ที่ไม่ทราบ, end-day inclusive candidate โดยไม่เพิ่มวัน, Sunday/Monday weekly boundary และ empty audit

Python audit 3 tests ตรวจ parser เดิมเทียบ literal parser จาก Notebook และรัน **Feature Builder เดิม 50 คอลัมน์** ด้วย fixtures ให้โปรโมชั่นสิ้นสุดวันอาทิตย์: สัปดาห์นั้น active 7 วัน และสัปดาห์ถัดไป active 0 วัน ไม่มีการเพิ่มวัน Fixtures มี festival categories เดิมครบเพื่อไม่เปลี่ยน schema ของ 50 features

งาน Promotion Audit นี้แยกจาก Unit Normalization commit และยังไม่ Stage/Commit
