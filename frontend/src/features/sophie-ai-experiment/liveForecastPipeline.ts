import type { AuthPort } from "../../lib/auth";
import type { PreparationRequest } from "./authenticatedPreparationContract";
import { PreparationValidationError, validatePreparationRequest } from "./authenticatedForecastPreparation";
import type { ForecastHorizonWeek } from "./forecastV4Contract";
import { executeAuthenticatedLocalV4, type LocalV4Origin, type LocalV4Output, type TrustedV4Preparation } from "./localV4Inference";
import type { ForecastV4ModelInput } from "./forecastV4Model";
import { analyzeForecastV4 } from "./suggestAdviceEngine";
import type { SuggestAdviceInput } from "./suggestAdviceContract";
import { adaptAdviceForMessenger, type AdviceLocale } from "./adviceMessengerAdapter";
import type { HistoryOrigin } from "./adviceHistoryRepository";

export type LiveForecastRequest = PreparationRequest & { runId: string; horizonWeeks: ForecastHorizonWeek };
/** Only a trusted server-side provider may construct this bundle after Phase 5B
 * and raw-context validation. No HTTP route accepts bundles or audit flags. */
export interface Phase7Sources {
  mode: "live" | "simulation";
  simulationId: string | null;
  dataSource: "supabase" | "fixture";
  inference: TrustedV4Preparation;
  advice: Omit<SuggestAdviceInput, "forecast" | "analysisId" | "generatedAt"> | null;
}

/** Coordinates existing contracts/engines. No database, storage, order or UI
 * mutation. An auth failure never invokes the source provider or Python. */
export async function runLiveForecastPipeline(options: {
  auth: Pick<AuthPort, "getUser">; request: LiveForecastRequest; today: string;
  analysisId: string; generatedAt: string; locale: AdviceLocale;
  prepare: (request: LiveForecastRequest) => Promise<Phase7Sources>;
  predict: (input: ForecastV4ModelInput, origin: LocalV4Origin) => Promise<LocalV4Output>;
}) {
  const captured: { sources?: Phase7Sources } = {};
  let stage = "source_preparation";
  try {
    const forecastResult = await executeAuthenticatedLocalV4({
      auth: options.auth, mode: options.request.mode, today: options.today,
      prepare: async () => {
        const invalid = (code: string): TrustedV4Preparation => ({ input: null, blockers: [code], audit: { contextKnownOnVerified: false, featureBuilderParityVerified: false, categoricalAndNaNHandlingVerified: false, runtimeVersionsPinned: false } });
        try { validatePreparationRequest(options.request, options.today); }
        catch (error) { return invalid(error instanceof PreparationValidationError ? error.code : "INVALID_FORECAST_SCOPE"); }
        if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(options.request.runId) || !Number.isInteger(options.request.horizonWeeks) || options.request.horizonWeeks < 1 || options.request.horizonWeeks > 8 ||
            !options.analysisId.trim() || !["en", "th"].includes(options.locale) || !Number.isFinite(Date.parse(options.generatedAt)) || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(options.generatedAt)) return invalid("INVALID_RUN_OR_ANALYSIS_METADATA");
        const sources = captured.sources = await options.prepare(options.request);
        const blockers = [...sources.inference.blockers];
        if (sources.mode !== options.request.mode || sources.simulationId !== (options.request.simulationId ?? null) || options.request.mode === "live" && sources.dataSource !== "supabase") blockers.push("SOURCE_NAMESPACE_MISMATCH");
        const input = sources.inference.input;
        if (input && (input.dataAsOfDate !== options.request.asOfDate || input.runId !== options.request.runId || input.horizonWeeks !== options.request.horizonWeeks || input.historyWeekly.some(row => row.week_start < options.request.historyStart))) blockers.push("PREPARED_REQUEST_SCOPE_MISMATCH");
        if (sources.advice && (sources.advice.dataSource !== sources.dataSource || sources.advice.inventory.sourceType !== (sources.mode === "live" ? "model" : "demo"))) blockers.push("ADVICE_SOURCE_MISMATCH");
        return { ...sources.inference, blockers };
      },
      predict: (input, origin) => { stage = "inference"; return options.predict(input, origin); },
    });
    if (forecastResult.status !== "ready") return { ...forecastResult, mode: options.request.mode, forecast: null, advice: null, messenger: null, history: null, liveEnabled: false as const };
    stage = "advice";
    const sources = captured.sources!;
    const origin: HistoryOrigin = options.request.mode === "live" ? { mode: "live", simulationId: null } : { mode: "simulation", simulationId: options.request.simulationId! };
    const base = { mode: sources.mode, simulationId: sources.simulationId, sourceLabel: sources.mode === "live" ? "LIVE" as const : "SIMULATION" as const, dataSource: sources.dataSource, execution: forecastResult.execution, forecast: forecastResult.forecast, liveEnabled: false as const };
    if (!sources.advice) return { ...base, status: "forecast_ready_advice_blocked" as const, blockers: ["VALIDATED_ADVICE_SOURCES_REQUIRED"], advice: null, messenger: null, history: null };
    const advice = analyzeForecastV4({ ...sources.advice, forecast: forecastResult.forecast, analysisId: options.analysisId, generatedAt: options.generatedAt });
    const messenger = adaptAdviceForMessenger(advice, options.locale);
    return { ...base, status: advice.status === "calculated" ? "ready" as const : advice.status === "partial" ? "partial" as const : "forecast_ready_advice_blocked" as const, blockers: advice.warnings.filter(w => w.severity === "blocking").map(w => w.code), advice, messenger,
      // Caller can pass this to the existing async History repository on an
      // explicit user save. Computation alone does not write a History entry.
      history: { origin, snapshot: messenger, adviceIds: messenger.cards.map(card => card.adviceId) },
    };
  } catch {
    // Do not log or echo provider/Python exceptions containing raw source data.
    return { status: "error" as const, mode: options.request.mode, blockers: [stage === "inference" ? "PYTHON_INFERENCE_FAILED" : stage === "advice" ? "ADVICE_INPUT_INVALID" : "SOURCE_PREPARATION_FAILED"], forecast: null, advice: null, messenger: null, history: null, liveEnabled: false as const };
  }
}
