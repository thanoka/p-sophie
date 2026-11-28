import type { WeeklyInputDraft } from "./authenticatedPreparationContract";
import { addDays, dateOnly } from "./supabaseDataAdapter";

/** Last complete Bangkok observation week; never include the week containing today. */
export function liveObservationCutoff(now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const today = ["year","month","day"].map(k => parts.find(p => p.type === k)!.value).join("-");
  const weekday = new Date(today + "T00:00:00Z").getUTCDay();
  return { today, completeWeeksThrough: addDays(today, -((weekday + 6) % 7) - 1), timezone: "Asia/Bangkok" as const };
}
/** Original Colab 20% holdout / four 12-week folds / 52 initial weeks, unchanged. */
export function trainingScheduleReadiness(rows: WeeklyInputDraft["historyWeekly"], cutoff: string) {
  if (dateOnly(cutoff) !== cutoff || new Date(cutoff).getUTCDay() !== 0) throw Error("COMPLETE_SUNDAY_CUTOFF_REQUIRED");
  const weeks = [...new Set(rows.map(r => r.week_start))].sort();
  const skus = [...new Set(rows.map(r => r.sku_id))].sort();
  const seen = new Set<string>();
  for(const r of rows) {
    if(dateOnly(r.week_start)!==r.week_start || new Date(r.week_start).getUTCDay()!==1 ||
       addDays(r.week_start,6)>cutoff || !r.sku_id || !Number.isFinite(r.target_qty) || r.target_qty<0) throw Error("INVALID_WEEKLY_TRAINING_ROW");
    const key=JSON.stringify([r.week_start,r.sku_id]);
    if(seen.has(key)) throw Error("DUPLICATE_WEEKLY_TRAINING_ROW");
    seen.add(key);
  }
  const contiguous=weeks.every((w,i)=>i===0||w===addDays(weeks[i-1],7));
  const completeGrid=rows.length===weeks.length*skus.length && weeks.length>0;
  const holdoutStartIndex=Math.floor(weeks.length*0.8);
  const initialTrainingWeeks=holdoutStartIndex-48;
  return { completeWeeks:weeks.length, menuCount:skus.length, weeklyRows:rows.length,
    firstWeek:weeks[0]??null,lastWeek:weeks.at(-1)??null,contiguous,completeGrid,
    original:{holdoutFraction:0.2,folds:4,validationWeeksPerFold:12,minimumInitialTrainingWeeks:52,
      initialTrainingWeeks,holdoutWeeks:weeks.length-holdoutStartIndex,minimumCompleteWeeks:125},
    ready:contiguous&&completeGrid&&addDays(weeks.at(-1)!,6)===cutoff&&initialTrainingWeeks>=52,
    alternativesForReview:[{folds:3,validationWeeksPerFold:8,initialTrainingWeeks:holdoutStartIndex-24,minimumCompleteWeeks:95,approvalRequired:true,selected:false}],
    methodologyChangeApproved:false,trainingExecuted:false };
}
export function exportPreparation(result: {
  mode: string; status: string; modelInputDraft: WeeklyInputDraft | null;
  validation: { forecastSourcesReady: boolean }; issues: readonly unknown[]; audit: unknown;
}, cutoff: string, now: Date) {
  const limit=liveObservationCutoff(now);
  if(result.mode!=="live" || cutoff>limit.completeWeeksThrough)throw Error("LIVE_COMPLETE_WEEKS_REQUIRED");
  if(!result.validation.forecastSourcesReady||!result.modelInputDraft)throw Error("VERIFIED_SUPABASE_PREPARATION_REQUIRED");
  if(result.modelInputDraft.dataAsOfDate!==cutoff)throw Error("AS_OF_MISMATCH");
  return {schemaVersion:1,source:"authenticated_supabase" as const,mode:"live" as const,
    timezone:limit.timezone,cutoff,extractedAt:now.toISOString(),
    preparationStatus:result.status,audit:result.audit,issues:result.issues,
    weekly:result.modelInputDraft.historyWeekly,
    training:trainingScheduleReadiness(result.modelInputDraft.historyWeekly,cutoff),
    featureMatrixReady:false,liveForecastEnabled:false};
}
