import fixture from "./forecastV4Fixture.json";
import type { ForecastV4ModelInput } from "./forecastV4Model";
import { addDays, dateOnly } from "./supabaseDataAdapter";
import { v4ArtifactInspection } from "./v4InferenceReadiness";

// Derived from the approved Notebook export: train_all uses weeks before holdout.
// This is bound to the current artifact, not a date a caller may redefine.
export const artifactTrainingDataThrough = addDays(fixture.modelInfo.holdout_start, -1);
type Context = ForecastV4ModelInput["contextTables"];
const keys = ["promotion", "promotion_items", "promotion_archive", "promo_archive_items", "festival_calendar", "menu"] as const;
const date = (value: unknown) => { const result = dateOnly(value); if (typeof value !== "string" || !value.trim()) throw Error("Invalid date"); return result; };

/** Calendar planning only; all 50 actual feature values remain Python's job. */
export function requiredColabHistoryStart(context: Context, asOf: string, horizonWeeks: number) {
  let required = addDays(asOf, -55);
  const first = addDays(asOf, 1), end = addDays(asOf, horizonWeeks * 7);
  for (const [table, endColumn] of [["promotion", "end_date"], ["promotion_archive", "expired_date"]] as const) for (const row of context[table]) {
    const start = date(row.start_date), through = date(row[endColumn]);
    if (start > end || through < first) continue;
    const threshold = addDays(start, -6);
    let last = addDays(threshold, -((new Date(threshold).getUTCDay() + 6) % 7));
    if (last >= threshold) last = addDays(last, -7);
    const earliest = addDays(last, -21);
    if (earliest < required) required = earliest;
  }
  return required;
}

/** Joins the existing Phase 5B draft to approved context. No reads, predictions,
 * guessed columns, alternative Forecast contract or silent range expansion. */
export function buildColabModelInput(options: {
  preparation: { modelInputDraft: Pick<ForecastV4ModelInput, "dataAsOfDate" | "historyWeekly"> | null; validation: { forecastSourcesReady: boolean } };
  runId: string; horizonWeeks: ForecastV4ModelInput["horizonWeeks"]; mode: "live" | "simulation";
  context: Context | null; evidence: ForecastV4ModelInput["dataPreparation"] | null;
}) {
  const blockers: string[] = [];
  const contextExclusions: Partial<Record<keyof Context, number>> = {};
  if (!options.preparation.validation.forecastSourcesReady || !options.preparation.modelInputDraft) blockers.push("PHASE5B_SOURCE_VALIDATION_REQUIRED");
  if (!options.context || keys.some(key => !Array.isArray(options.context![key])) || !options.context.menu.length) blockers.push("SIX_VALIDATED_RAW_CONTEXT_TABLES_REQUIRED");
  if (options.mode === "live" && (!options.evidence || options.evidence.mode !== "live" || options.evidence.dataSource !== "supabase" || options.evidence.quantityMeaning !== "team-confirmed-net-nonnegative" || !options.evidence.rulesReference)) blockers.push("LIVE_CANCEL_REFUND_NET_RULES_NOT_VERIFIED");
  const draft = options.preparation.modelInputDraft;
  let requiredFrom: string | null = null;
  let context = options.context;
  if (context && draft) {
    context = { ...context };
    try {
      if (options.mode === "live") {
        const evidence = options.evidence;
        if (draft.dataAsOfDate < artifactTrainingDataThrough || evidence?.trainingDataThrough !== artifactTrainingDataThrough || !evidence.trainingReference) blockers.push("ARTIFACT_TRAINING_PERIOD_NOT_VALID_FOR_ASOF");
        if (!evidence?.dataAvailabilityDate || date(evidence.dataAvailabilityDate) > draft.dataAsOfDate) blockers.push("DATA_AVAILABILITY_NOT_VERIFIED_ASOF");
        for (const key of keys) {
          const column = evidence?.knownOnColumns[key];
          if (!evidence?.contextReference || !column || context[key].some(row => !Object.hasOwn(row, column))) blockers.push("CONTEXT_KNOWN_ON_NOT_VERIFIED:" + key);
          else {
            const before = context[key].length;
            context[key] = context[key].filter(row => date(row[column]) <= draft.dataAsOfDate);
            contextExclusions[key] = before - context[key].length;
          }
        }
      }
      requiredFrom = requiredColabHistoryStart(context, draft.dataAsOfDate, options.horizonWeeks);
      const seen = new Set(draft.historyWeekly.map(row => JSON.stringify([row.sku_id, row.week_start])));
      for (const menu of context.menu) for (let week = requiredFrom; week <= addDays(draft.dataAsOfDate, -6); week = addDays(week, 7)) {
        if (!seen.has(JSON.stringify([menu.sku_id, week]))) { blockers.push("CONTEXT_DEPENDENT_HISTORY_INCOMPLETE"); break; }
      }
    } catch { blockers.push("CONTEXT_DATE_OR_MAPPING_INVALID"); }
  }
  const input: ForecastV4ModelInput | null = blockers.length || !draft || !context ? null : {
    ...draft, runId: options.runId, horizonWeeks: options.horizonWeeks,
    modelVersion: `sha256:${v4ArtifactInspection.modelSHA256}`, featureColumns: fixture.modelInfo.feature_columns,
    contextTables: context, ...(options.evidence ? { dataPreparation: options.evidence } : {}),
  };
  return { input, blockers: [...new Set(blockers)], requiredHistoryStart: requiredFrom, contextExclusions };
}
