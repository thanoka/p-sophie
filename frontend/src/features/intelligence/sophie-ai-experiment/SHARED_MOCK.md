# Shared Mock — Forecast / BOM / Inventory / Sophie AI

> Current navigation update: purchase recommendations have moved from Forecast to `/purchasing/`, alongside Suppliers and Documents. Forecast retains a “Review purchasing” link. All built-in website/chat/document text is now English. Older Thai labels and Forecast-table instructions below describe prior versions. Supplier records and ingredient assignments persist in `stocksophie-demo-v1`; purchase workflow decisions and documents remain session-only. See `../../operations/purchasing/README.md` for the current page.

## เลือกซื้อ / แก้จำนวน / ปฏิเสธพร้อมเหตุผล / ใบคำสั่งซื้อจำลอง

ตารางมี checkbox เลือกรายการ, เลือกทั้งหมด/ล้างการเลือก, ตัวกรองแสดงเฉพาะที่เลือก, จำนวนที่จะสั่งแยกจากยอดแนะนำ และปุ่มปฏิเสธรายรายการหรือหลายรายการพร้อมกัน ต้องกรอกเหตุผล 1–500 ตัวอักษรและรายการที่ปฏิเสธจะไม่รวมในใบจำลอง เลือกกลับได้หลังยกเลิกการปฏิเสธ ไม่มีการเปลี่ยนยอด Forecast หรือ stock ต้นทาง

เริ่มเลือกเฉพาะรายการขาดที่มีข้อมูลจัดซื้อผ่านการตรวจ ผู้จัดการแก้จำนวนได้มากกว่า 0, ไม่เกิน 1,000,000 และทศนิยมไม่เกิน 3 ตำแหน่ง (หน่วย each ต้องจำนวนเต็ม) ถ้าต่ำกว่าคำแนะนำ/ขั้นต่ำจะแจ้งเตือนแต่อนุญาตให้ทบทวนและยืนยันใบจำลองได้ ยังไม่มีการบังคับเงื่อนไขขั้นต่ำของซัพพลายเออร์จริง

ปุ่ม “ตรวจรายการและออกใบคำสั่งซื้อจำลอง” แสดงเฉพาะรายการที่เลือกและจำนวนที่แก้ แยกกลุ่มซัพพลายเออร์ ใช้ต้นทุน USD จากเดโม ไม่ใช่ supplier quote ไม่รวมภาษี/ค่าขนส่ง ยอดรวมเท่ากับผลรวมมูลค่าแต่ละบรรทัดที่ปัดเป็นเซนต์แล้ว สามารถใส่หมายเหตุและยืนยันออกเอกสาร `DEMO-PO-...` จากนั้นดาวน์โหลด HTML เพื่อเปิดพิมพ์หรือ Save as PDF ผ่านเบราว์เซอร์

เอกสารเป็น snapshot คงที่ ณ ตอนออกใบ การแก้จำนวนภายหลังไม่แก้เอกสารเก่า ป้องกันออกใบซ้ำสำหรับ source/รายการ/จำนวนเดียวกัน หากข้อมูลหรือการเลือกเปลี่ยนขณะ preview จะไม่ยืนยันใบเก่า เอกสารที่ออกแล้วเปิดดูย้อนหลังได้ในรอบการเปิดเว็บนี้ การออกใบไม่เรียก `DemoProvider.update`, ไม่เพิ่ม orders, ไม่จอง/หัก stock, ไม่ส่งถึงซัพพลายเออร์ และไม่แตะ backend

รายการเลือก/จำนวนแก้/เหตุผลปฏิเสธใช้ context ร่วมกันกับแชท แชทเปิดหน้าต่างแก้รายการเดียวกันได้ การเลือกใหม่หรือเปลี่ยน source จะไม่แสดงสถานะตอบรับเก่ากับชุดใหม่ Source รวมราคา/ซัพพลายเออร์/ร้านด้วยเพื่อไม่ใช้ราคาที่เปลี่ยนไปกับ preview เก่า การ reload ล้างการเลือก/เหตุผล/ประวัติใบจำลอง จึงต้องดาวน์โหลดเอกสารที่ต้องการเก็บก่อน

ไฟล์เพิ่ม: `purchaseDraft.ts` (validation/เอกสาร HTML), `PurchaseWorkflow.tsx`, `purchase-workflow.module.css`, `purchaseDraft.test.ts`; ปรับ `PurchaseSuggestions.tsx`, `SharedAnalysisProvider.tsx`, `NotificationCards.tsx` และให้ Escape ของแชทไม่แทรกการปิด dialog

ทดสอบ Browser แล้ว: ลด Ground Beef จาก 16 เป็น 12.5 kg, เลือก Herb Butter 2 kg, ปฏิเสธ Romaine ด้วยเหตุผล (ปุ่มยืนยันปิดเมื่อเหตุผลว่าง), กรองให้เหลือ 2 รายการ, preview มีเพียง 2 รายการรวม $209.80 พร้อมเตือนจำนวนต่ำกว่าคำแนะนำ, ออก/ดาวน์โหลด HTML ได้ และยืนยันซ้ำยังมีใบเดียว ภาพตัวอย่าง: `screenshots/demo-purchase-order.jpg`

ใช้ข้อมูลตัวอย่างเดิมใน `frontend/src/data/demo.json` โดยไม่เปลี่ยน fixture, ไม่เรียกโมเดล/Notebook, ไม่แก้ backend และไม่สร้าง Purchase Order

## แหล่งข้อมูลเดียว

- `DemoProvider` ตัวเดิมถูกย้ายขึ้น root layout และ mount เพียงครั้งเดียว จึงใช้ Inventory/Menu ที่โหลดจาก localStorage ของเว็บร่วมกันทุกหน้า ไม่สร้าง provider/stock สำเนาแยกสำหรับแชท
- `sharedSnapshot.ts` แปลง Forecast เดิม + stock batches/BOM ใน state เป็น snapshot แบบอ่านอย่างเดียว
- `SharedAnalysisProvider.tsx` คำนวณ analysis ส่วนกลางหนึ่งชุด และให้ `PurchaseSuggestions.tsx` กับ `SophieChatDemo.tsx` อ่าน object เดียวกัน
- horizon 7/14 วันใช้ร่วมกัน เลือกจากหน้า Forecast หรือแชทแล้วอีกด้านเปลี่ยนทันที วันที่ snapshot ยึด `demo.asOf = 2026-06-30`, เริ่ม Forecast 2026-07-01
- ตัวกรองหมวด/เมนูกรองกราฟและยอดเมนูในหน้า Forecast เท่านั้น ตารางซื้อและแชทระบุ **ทุกเมนู** เสมอ เพื่อไม่ลด demand รวมของวัตถุดิบที่ใช้ร่วมกันระหว่างเมนูโดยไม่ตั้งใจ
- ไม่ใช่ระบบอัปเดต Forecast รายวัน เพียงคำนวณ BOM/ยอดซื้อใหม่เมื่อ horizon, stock หรือสูตรเดโมเปลี่ยน Forecast ยอดเมนูยังเป็นค่าคงที่เดิม

## สูตรและขอบเขต

1. Stock พร้อมใช้ = ผลรวมล็อตที่ไม่หมดอายุ ณ วัน snapshot เช่น Salmon Fillet = 6.5 + 8.2 = 14.7 kg; expiry card แสดงจำนวนของแต่ละล็อตแยก ไม่อ้างว่าล็อตเดียวคือยอดทั้งหมด
2. Demand วัตถุดิบ = ผลรวม `projected menu quantity × recipe quantity` ของทุกเมนูในช่วงที่เลือก รวมการใช้วัตถุดิบเดียวกันข้ามเมนู
3. Shared mode ใช้ demand **ทั้ง 7/14 วัน** เป็นจำนวนคาดใช้และคำนวณขาด ไม่ใช้ Lead time เป็นช่วง demand อย่างเดียว จึงตรงกับตารางซื้อและยอด Forecast ในช่วงนั้น
4. ขาด = max(0, คาดใช้ − stock พร้อมใช้) โดยไม่หัก inbound ที่ยังไม่มีวันรับของยืนยัน หากมี Approved orders ในเดโมจะแจ้งคำเตือน; เมื่อรับของเข้าในระบบเดิม stock ที่เพิ่มจะสะท้อนเข้าการวิเคราะห์
5. ซื้อทดลอง = max(ceil(ส่วนขาด), ceil(minimumOrder)) เฉพาะเมื่อขาด; หน่วยซื้อใช้หน่วยฐานเดียวกับวัตถุดิบ ปัดทีละ 1 kg/L/each ตามแนวทางการปัดของเดโมเดิม ไม่สมมติว่ามีแพ็กจริงจากซัพพลายเออร์
6. Surplus คัดเฉพาะวัตถุดิบที่มี demand ใน Forecast และ stock > 2 เท่า demand ไม่เรียกของที่ยังไม่มีเมนู/Forecast ว่า overstock เพราะใช้เป็นศูนย์
7. ตรวจ BOM ทุก ingredient และหัก stock ร่วมกันก่อนเสนอแผนผลิตเพิ่มเหมือน engine เดิม; ถ้า BOM ของเมนูใน Forecast ขาด/หน่วยผิดจะหยุดเสนอซื้อและแผนผลิต ไม่เอา partial demand เป็นยอดร้าน
8. แผนผลิตกัน demand ทั้งช่วงก่อน แล้วจัดสรร stock ส่วนที่เหลือตามลำดับเมนู จำกัด 10 จาน/เมนูเพื่อสาธิต ไม่ใช่การ optimize กำไรและยังไม่จำลอง expiry ระหว่างช่วง Forecast
9. สูตรใน menu เดิมไม่มี flag รับรอง BOM ครบจาก master ภายนอก จึงตรวจได้เพียงองค์ประกอบใน recipe ที่มีอยู่; ต้องรับรองความครบของ BOM ก่อนใช้จริง

## ตัวอย่างจาก fixture เดิม

| Horizon | Forecast รวมทุกเมนู | Salmon พร้อมใช้ | Salmon คาดใช้ | Salmon ขาด | แนะนำซื้อ |
| --- | ---: | ---: | ---: | ---: | ---: |
| 7 วัน | 487 หน่วยเมนู | 14.7 kg | 11.28 kg | 0 kg | 0 kg |
| 14 วัน | 998 หน่วยเมนู | 14.7 kg | 23.28 kg | 8.58 kg | 9 kg |

Ground Beef ใน 7 วันใช้รวมจาก Burger และ Ragu 21.03 kg เทียบ stock 5.2 kg จึงขาด 15.83 kg และเสนอซื้อ 16 kg

ค่าตารางนี้ใช้ fixture เดิมที่ไม่แก้ หาก browser มีการแก้ stock/BOM ไว้ ระบบจะใช้ค่าจาก state ที่โหลดขึ้นมาจริงและทั้งสองหน้าจะตรงกัน โดยไม่ reset ข้อมูลผู้ใช้

## UI และสถานะตอบรับ

- ตาราง “คำแนะนำจัดซื้อวัตถุดิบ” อยู่หลังกราฟใน Forecast: มีพร้อมใช้ / คาดใช้ N วัน / ขาด / เสนอซื้อ พร้อมหน่วยทุกช่อง
- เริ่มแสดงรายการขาด มีปุ่มดูวัตถุดิบทั้งหมดที่อยู่ใน Forecast เพื่อดูรายการที่ยังเพียงพอด้วย
- ปุ่มดูเหตุผล/ตรวจคำแนะนำเปิด Sophie AI หัวข้อจัดซื้อ ใช้ชุดคำแนะนำทุกวัตถุดิบเดียวกัน
- การรับ/ปฏิเสธเป็น **ทั้งชุดคำแนะนำจัดซื้อ** ในหน่วยความจำ สถานะในตารางกับแชทตรงกัน ไม่สร้าง order และไม่บันทึกลงฐานข้อมูล/Inventory
- เมื่อ horizon/stock/BOM เปลี่ยน สถานะเก่าจะไม่ถูกนำมาแสดงกับ analysis ชุดใหม่ ต้องตอบรับผลใหม่ Reload ล้างการตอบรับทดลอง; Stock/Menu เดิมยังถูกเก็บโดย DemoProvider ตามปกติ
- คงรูป `girl.png`, รูปแบบ UI, ปุ่มปิด และ route เดิม Mock สถานการณ์แยกใน `mockData.ts` เก็บไว้ให้ engine tests เท่านั้น ไม่ถูกเลือกเป็นข้อมูล runtime ของแชท

## ไฟล์เดิมที่เปลี่ยนและผลกระทบ

| ไฟล์ | ผลกระทบ |
| --- | --- |
| `src/app/layout.tsx` | ครอบ DemoProvider + analysis provider ส่วนกลาง เพื่อให้ปุ่มแชทใน root เข้าถึง state เดียวกับหน้าเว็บ |
| `src/components/workspace.tsx` | เอา DemoProvider ที่ซ้อนเดิมออก ให้ WorkspaceFrame อ่าน provider จาก root ไม่มี migration/localStorage key ใหม่ |
| `src/components/sophie-ai-button.tsx` | อ่านสถานะเปิดแชทจาก context เพื่อให้เปิดจากตารางได้ |
| `src/features/intelligence/forecast.tsx` | ใช้ horizon ร่วมและแทรกตารางจัดซื้อ ไม่เปลี่ยน forecast values/กราฟ/ตัวกรองเดิม |
| ไฟล์แชท/engine ในโฟลเดอร์ทดลอง | รับ shared analysis, แยกหน่วยฐานจากแพ็กซัพพลายเออร์, รองรับ demand ทั้ง horizon และสถานะร่วม |

ไม่มี dependency ใหม่, route ใหม่, DB migration หรือ model rewrite

## เปิดทดสอบ

```powershell
cd C:\Users\atime\p-sophie\frontend
npm run dev
```

เปิด http://localhost:3000/forecast/ แล้ว:

1. เลื่อนใต้กราฟ พบตารางคำแนะนำซื้อ 7 วัน; กดดูวัตถุดิบทั้งหมดจะเห็น Salmon stock 14.7 kg / คาดใช้ 11.28 kg / ขาด 0 kg
2. กด “ดูเหตุผลใน Sophie AI” พบ shortage ชุดเดียวกับตาราง เช่น Ground Beef 15.83 kg
3. เลือก 14 days ในหน้า Forecast; แชทแสดง 14 วันและ Salmon ขาด 8.58 kg / เสนอซื้อ 9 kg เหมือนตาราง
4. เลือก 7 วันจากแชท; ปุ่มหน้า Forecast กลับเป็น 7 days และยอดเมนูรวม 487
5. กรอง Category เป็น Seafood; กราฟเปลี่ยนเป็นยอดเฉพาะ Seafood แต่ตารางซื้อและแชทคงระบุทุกเมนู และเลขรวมจัดซื้อไม่เปลี่ยน
6. รับคำแนะนำทดลองในแชท; ตารางแสดงรับคำแนะนำแล้ว เปลี่ยน horizon แล้วสถานะนั้นไม่ตามไปผลชุดใหม่
7. การแก้ stock/BOM ในฟีเจอร์เดิมจะทำให้ analysis ทั้งสองส่วนคำนวณใหม่ร่วมกัน โดยไม่ต้องพิมพ์ถาม (ไม่ใช่การเรียก Forecast ใหม่)

## ตรวจโค้ด

```powershell
npm run typecheck
npm run build
$testOutput = Join-Path $env:TEMP 'stocksophie-shared-tests'
& .\node_modules\.bin\tsc.cmd src/features/intelligence/sophie-ai-experiment/adviceEngine.test.ts src/features/intelligence/sophie-ai-experiment/sharedSnapshot.test.ts src/features/intelligence/sophie-ai-experiment/purchaseDraft.test.ts --rootDir src --outDir $testOutput --module commonjs --moduleResolution node --target ES2020 --esModuleInterop --resolveJsonModule --skipLibCheck
if ($LASTEXITCODE -eq 0) {
  node (Join-Path $testOutput 'features/intelligence/sophie-ai-experiment/adviceEngine.test.js')
  node (Join-Path $testOutput 'features/intelligence/sophie-ai-experiment/sharedSnapshot.test.js')
  node (Join-Path $testOutput 'features/intelligence/sophie-ai-experiment/purchaseDraft.test.js')
}
```

Shared tests ตรวจผล 487/998, ผลรวม stock ทุกล็อต, shortage/BOM/MOQ, stock/BOM edits, unknown menu mappings, unreceived orders และยืนยันว่าไม่แก้ fixture ต้นฉบับ

ตรวจรอบนี้ผ่าน TypeScript, production build และ tests ทั้งสองชุด Browser ยืนยันว่าเปิดตารางไปแชทได้, Salmon 14 วันตรงกัน, เปลี่ยน horizon จากแชทส่งผลถึง Forecast, สถานะรับคำแนะนำปรากฏทั้งสองส่วนและหายเมื่อเปลี่ยนช่วง และการกรอง Seafood ไม่ลด demand จัดซื้อทุกเมนู ภาพยืนยัน: `screenshots/shared-forecast-chat.jpg`

ก่อนใช้งานจริงยังต้องเชื่อม output Notebook/API, mapping SKU/หน่วย, inventory lot ledger สด, receipt dates, FEFO/shelf-life simulation, supplier purchase units และ manager audit/auth ส่วน Notebook/model ที่ตรวจพบเดิมยังไม่ถูกเปลี่ยนหรือรันใหม่
