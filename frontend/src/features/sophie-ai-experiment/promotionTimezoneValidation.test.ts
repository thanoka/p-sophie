import assert from "node:assert/strict";
import { test } from "node:test";
import { calendarEvent, contextFeatures, dateOnly, saleRecord, weeklySales } from "./supabaseDataAdapter";
import { auditPromotionEndDates } from "./promotionTimezoneValidation";

test("current adapter retains SQL date labels but converts POS instants to Bangkok dates", () => {
  assert.equal(dateOnly("2026-11-22"), "2026-11-22");
  assert.equal(dateOnly("2026-11-22T17:02:53Z"), "2026-11-23");
  assert.equal(dateOnly("2026-11-22T22:51:58Z"), "2026-11-23");
  const event = calendarEvent({ id: "TEST-PROMO", startDate: "2026-11-16", endDate: "2026-11-22", knownOn: "2026-11-01", menuSkuId: "SKU-M-A" });
  assert.equal(event.endDate, "2026-11-22");
  const scope = { asOfDate: "2026-11-22", today: "2026-11-24", mode: "live" as const };
  assert.equal(contextFeatures([event], "2026-11-16", scope).length, 1);
  assert.equal(contextFeatures([event], "2026-11-23", scope).length, 0);
});

test("synthetic 1495-row reproduction reports both timezone candidates without approving either", () => {
  // Synthetic instants reproduce reported Bangkok 00:02:53–05:51:58; no DB export.
  const start = Date.parse("2026-11-22T17:02:53Z"), end = Date.parse("2026-11-22T22:51:58Z");
  const input = Array.from({ length: 1495 }, (_, i) => ({ soldAt: new Date(start + Math.floor((end - start) * i / 1494)).toISOString(), endDate: "2026-11-22" }));
  const before = structuredClone(input), report = auditPromotionEndDates(input);
  assert.equal(report.summary.inputRows, 1495); assert.equal(report.summary.comparedRows, 1495);
  assert.equal(report.summary.timezoneDisagreements, 1495);
  assert.deepEqual(report.summary.candidates.UTC, { onOrBeforeEndDate: 1495, afterEndDate: 0 });
  assert.deepEqual(report.summary.candidates["Asia/Bangkok"], { onOrBeforeEndDate: 0, afterEndDate: 1495 });
  assert.equal(report.selectedBusinessTimezone, null); assert.equal(report.businessVerdict, "blocked");
  assert.ok(report.blockers.includes("PROMOTION_BUSINESS_TIMEZONE_NOT_CONFIRMED"));
  assert.ok(report.rows.every(row => row.status === "compared" && row.endDate === "2026-11-22"));
  assert.deepEqual(input, before);
});

test("equivalent Z, PostgreSQL offset and Date instants give identical diagnostics", () => {
  const values = ["2026-11-22T17:02:53Z", "2026-11-22 17:02:53+00", "2026-11-22T17:02:53+0000", "2026-11-23T00:02:53+07:00", new Date("2026-11-22T17:02:53Z")];
  const rows = auditPromotionEndDates(values.map(soldAt => ({ soldAt, endDate: "2026-11-22" }))).rows;
  const first = rows[0]; assert.equal(first.status, "compared");
  for (const row of rows) { assert.equal(row.status, "compared"); assert.deepEqual(row.candidates, first.candidates); }
});

test("inclusive date candidate covers the end day only; it never adds a grace day", () => {
  for (const offset of ["Z", "+07:00"]) {
    const zone = offset === "Z" ? "UTC" : "Asia/Bangkok";
    const report = auditPromotionEndDates(["2026-11-22T00:00:00", "2026-11-22T23:59:59.999999", "2026-11-23T00:00:00", "2026-11-24T00:00:00"].map(t => ({ soldAt: t + offset, endDate: "2026-11-22" })));
    assert.deepEqual(report.summary.candidates[zone], { onOrBeforeEndDate: 2, afterEndDate: 2 });
    assert.ok(report.rows.every(row => row.status === "compared" && row.endDate === "2026-11-22"));
  }
});

test("missing offsets remain unknown even though the existing adapter assumes Bangkok", () => {
  assert.equal(dateOnly("2026-11-23 00:02:53"), "2026-11-23");
  const report = auditPromotionEndDates(["2026-11-23 00:02:53", "2026-11-23", null, "bad", "2026-02-30T00:00:00Z", "2026-11-22T24:00:00Z", "2026-11-22T00:00:00+14:30", new Date(NaN)].map(soldAt => ({ soldAt, endDate: "2026-11-22" })));
  assert.equal(report.summary.comparedRows, 0); assert.equal(report.summary.notComparableRows, 8);
  assert.deepEqual(report.summary.candidates.UTC, { onOrBeforeEndDate: 0, afterEndDate: 0 });
  assert.ok(report.rows.slice(0, 2).every(row => row.status === "not_comparable" && row.reason === "TIMESTAMP_OFFSET_REQUIRED"));
  assert.ok(report.blockers.includes("PROMOTION_ROWS_NOT_COMPARABLE"));
});

test("date-only End_Date rejects invalid calendars, timestamps and missing values", () => {
  const report = auditPromotionEndDates(["2026-02-29", "2026-11-22T00:00:00Z", new Date("2026-11-22"), "22/11/2026", null, ""].map(endDate => ({ soldAt: "2026-11-22T12:00:00Z", endDate })));
  assert.equal(report.summary.notComparableRows, 6);
  assert.ok(report.rows.every(row => row.status === "not_comparable" && row.reason === "INVALID_DATE_ONLY_END"));
  assert.equal(auditPromotionEndDates([{ soldAt: "2024-02-29T12:00:00Z", endDate: "2024-02-29" }]).summary.comparedRows, 1);
});

test("Sunday UTC vs Monday Bangkok changes weekly targets, not just promotion labels", () => {
  const soldAt = "2026-11-22T17:02:53Z";
  const row = saleRecord({ soldAt, menuSkuId: "SKU-M-A", quantity: 3, promotionId: "TEST-PROMO" });
  const result = weeklySales([row], [{ menuSkuId: "SKU-M-A", name: "Fixture" }], { asOfDate: "2026-11-29", today: "2026-11-30", mode: "historical_simulation" });
  assert.equal(result[0].week_start, "2026-11-23"); assert.equal(result[0].target_qty, 3);
  assert.equal(auditPromotionEndDates([{ soldAt, endDate: "2026-11-22" }]).rows[0].status, "compared");
});

test("an empty audit cannot approve readiness or establish coverage", () => {
  const report = auditPromotionEndDates([]);
  assert.equal(report.businessVerdict, "blocked"); assert.equal(report.summary.inputRows, 0);
  assert.ok(report.blockers.includes("NO_PROMOTION_ROWS_AUDITED"));
});
