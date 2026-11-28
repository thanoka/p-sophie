import { dateOnly } from "./supabaseDataAdapter";

/** Diagnostic candidates only: neither timezone is an approved business rule. */
export const promotionAuditTimezones = ["UTC", "Asia/Bangkok"] as const;
type CandidateTimezone = typeof promotionAuditTimezones[number];
type Comparison = { saleDate: string; onOrBeforeEndDate: boolean };
export type PromotionEndAuditInput = { soldAt: unknown; endDate: unknown };
export type PromotionEndAuditRow =
  | { sourceIndex: number; status: "compared"; endDate: string; candidates: Record<CandidateTimezone, Comparison>; disagreement: boolean }
  | { sourceIndex: number; status: "not_comparable"; reason: "INVALID_DATE_ONLY_END" | "TIMESTAMP_OFFSET_REQUIRED" | "INVALID_POS_TIMESTAMP" };

function calendarDate(value: unknown): string {
  // A SQL date is a calendar label, not UTC midnight or an instant to convert.
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error("INVALID_DATE_ONLY_END");
  return dateOnly(value);
}

function instant(value: unknown): Date {
  if (value instanceof Date) {
    if (!Number.isFinite(value.valueOf())) throw Error("INVALID_POS_TIMESTAMP");
    return new Date(value.valueOf());
  }
  if (typeof value !== "string") throw Error("INVALID_POS_TIMESTAMP");
  const input = value.trim();
  // Do not reuse dateOnly's Bangkok default for a timestamp with no offset.
  if (/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?)?$/.test(input)) throw Error("TIMESTAMP_OFFSET_REQUIRED");
  const match = /^(\d{4}-\d{2}-\d{2})[T ](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(Z|[+-](?:0\d|1[0-3])(?::?[0-5]\d)?|[+-]14(?::?00)?)$/.exec(input);
  if (!match) throw Error("INVALID_POS_TIMESTAMP");
  try { calendarDate(match[1]); } catch { throw Error("INVALID_POS_TIMESTAMP"); }
  const parsed = new Date(input.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
  if (!Number.isFinite(parsed.valueOf())) throw Error("INVALID_POS_TIMESTAMP");
  return parsed;
}

const formatters = Object.fromEntries(promotionAuditTimezones.map(timeZone => [timeZone, new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })])) as Record<CandidateTimezone, Intl.DateTimeFormat>;
function dayInZone(value: Date, zone: CandidateTimezone): string {
  const parts = formatters[zone].formatToParts(value);
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)!.value).join("-");
}

/** No queries, filtering of POS, End_Date adjustment, feature mutation or readiness approval. */
export function auditPromotionEndDates(input: readonly PromotionEndAuditInput[]) {
  const rows: PromotionEndAuditRow[] = input.map((row, sourceIndex) => {
    let endDate: string;
    try { endDate = calendarDate(row.endDate); }
    catch { return { sourceIndex, status: "not_comparable", reason: "INVALID_DATE_ONLY_END" }; }
    let soldAt: Date;
    try { soldAt = instant(row.soldAt); }
    catch (error) { return { sourceIndex, status: "not_comparable", reason: error instanceof Error && error.message === "TIMESTAMP_OFFSET_REQUIRED" ? "TIMESTAMP_OFFSET_REQUIRED" : "INVALID_POS_TIMESTAMP" }; }
    const candidates = Object.fromEntries(promotionAuditTimezones.map(zone => {
      const saleDate = dayInZone(soldAt, zone);
      return [zone, { saleDate, onOrBeforeEndDate: saleDate <= endDate }];
    })) as Record<CandidateTimezone, Comparison>;
    return { sourceIndex, status: "compared", endDate, candidates, disagreement: candidates.UTC.onOrBeforeEndDate !== candidates["Asia/Bangkok"].onOrBeforeEndDate };
  });
  const compared = rows.filter(row => row.status === "compared");
  return {
    purpose: "diagnostic_only" as const,
    selectedBusinessTimezone: null,
    businessVerdict: "blocked" as const,
    // Inclusive comparison is a named candidate for comparison with Colab, not authorization.
    candidateEndConvention: "sale_calendar_date_lte_unchanged_end_date" as const,
    blockers: ["PROMOTION_BUSINESS_TIMEZONE_NOT_CONFIRMED", "PROMOTION_END_INCLUSIVITY_NOT_CONFIRMED", ...(rows.length !== compared.length ? ["PROMOTION_ROWS_NOT_COMPARABLE"] : []), ...(!rows.length ? ["NO_PROMOTION_ROWS_AUDITED"] : [])],
    summary: {
      inputRows: rows.length, comparedRows: compared.length, notComparableRows: rows.length - compared.length,
      timezoneDisagreements: compared.filter(row => row.disagreement).length,
      candidates: Object.fromEntries(promotionAuditTimezones.map(zone => [zone, {
        onOrBeforeEndDate: compared.filter(row => row.candidates[zone].onOrBeforeEndDate).length,
        afterEndDate: compared.filter(row => !row.candidates[zone].onOrBeforeEndDate).length,
      }])) as Record<CandidateTimezone, { onOrBeforeEndDate: number; afterEndDate: number }>,
    },
    rows,
  };
}
