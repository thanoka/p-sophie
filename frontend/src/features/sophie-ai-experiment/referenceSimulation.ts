import { verifyAuthenticatedUser, type AuthPort } from "../../lib/auth";
import { adaptLocalV4Output, type LocalV4Output } from "./localV4Inference";
import { analyzeForecastV4 } from "./suggestAdviceEngine";
import { bomRecord, inventoryRecord, inventorySnapshot, menuRecord, numeric, skuMasterRecord, type Row } from "./supabaseDataAdapter";
import type { ForecastV4Run } from "./forecastV4Contract";
import type { SuggestAdviceResult } from "./suggestAdviceContract";
import { adaptAdviceForMessenger, type AdviceLocale } from "./adviceMessengerAdapter";
import { classifySophieIntent, type SophieReply } from "./sophieMessengerController";

export const referenceSimulationAsOf = "2027-12-26";
const preparedArchiveHash = "1cefb4fe46919e75ebe392cce1b09048831dc1b8db8cfb26d66d502025710961";
export interface ReferenceSimulationOutput extends LocalV4Output {
  parity: { passed: boolean; comparedWeeks: number; comparedRows: number; uncomparedLocalWeeks: number; maxAbsoluteError: number };
  simulationSources: { archiveSHA256: string; asOfDate: string; recipeScope: string; menus: Row[]; bom: Row[]; masters: Row[]; inventory: Row[] };
}
export interface SimulationResult {
  mode: "simulation"; sourceLabel: "SIMULATION"; origin: "historical_simulation"; liveEnabled: false;
  status: "ready" | "partial" | "forecast_ready_advice_blocked";
  forecast: ForecastV4Run; advice: SuggestAdviceResult | null; blockers: string[];
  parity: ReferenceSimulationOutput["parity"];
}

/** The inner Phase 1 contract uses sourceType=demo for simulations. The outer
 * envelope explicitly distinguishes actual local inference from synthetic Demo. */
export function prepareReferenceSimulation(value: ReferenceSimulationOutput, weeks: number, runId: string, generatedAt: string): SimulationResult {
  const { forecast } = adaptLocalV4Output(value, { runId, dataAsOfDate: referenceSimulationAsOf, horizonWeeks: weeks, origin: "historical_simulation" });
  if (forecast.forecasts.length !== 43 * weeks || new Set(forecast.forecasts.map(row => row.menuSkuId)).size !== 43 || Array.from({ length: weeks }, (_, i) => i + 1).some(week => forecast.forecasts.filter(row => row.horizonWeek === week).length !== 43) || !value.parity?.passed || value.parity.comparedWeeks !== Math.min(weeks, 4) || value.parity.comparedRows !== 43 * Math.min(weeks, 4) || !Number.isFinite(value.parity.maxAbsoluteError) || value.parity.maxAbsoluteError > 0.001 || value.parity.uncomparedLocalWeeks !== Math.max(0, weeks - 4)) throw Error("SIMULATION_SCOPE_OR_PARITY_FAILED");
  const base = { mode: "simulation" as const, sourceLabel: "SIMULATION" as const, origin: "historical_simulation" as const, liveEnabled: false as const, forecast, parity: value.parity };
  try {
    const source = value.simulationSources;
    if (source?.archiveSHA256 !== preparedArchiveHash || source.asOfDate !== referenceSimulationAsOf || source.recipeScope !== "prepared_reference_only") throw Error("UNVERIFIED_REFERENCE_ADVICE");
    const menus = source.menus.map(menuRecord), bom = source.bom.map(bomRecord), masters = source.masters.map(skuMasterRecord);
    if (menus.length !== 43 || menus.some(menu => !Object.hasOwn(value.skuCatalog, menu.menuSkuId))) throw Error("REFERENCE_MENU_SCOPE_MISMATCH");
    const inventory = inventorySnapshot(source.inventory.map(inventoryRecord), { asOfDate: referenceSimulationAsOf, today: referenceSimulationAsOf, mode: "historical_simulation" }, masters.map(row => row.ingredientSkuId));
    const advice = analyzeForecastV4({ forecast, menus, bom, masters,
      // Completeness describes the hash-verified reference recipe definitions,
      // not a claim about current business recipes or Supabase data.
      completeBomMenuSkuIds: menus.filter(menu => bom.some(line => line.menuSkuId === menu.menuSkuId)).map(menu => menu.menuSkuId),
      inventory: { ...inventory, sourceType: "demo", snapshotId: `simulation:${preparedArchiveHash}:${referenceSimulationAsOf}` },
      pendingPurchaseOrders: Object.fromEntries(masters.map(row => [row.ingredientSkuId, { status: "unknown" as const, quantityBase: null }])),
      packSizesBase: Object.fromEntries(source.masters.map(row => { let pack: number | null = null; try { pack = numeric(row.packSizeBase); } catch { /* Invalid packs stay missing. */ } return [String(row.ingredientSkuId), pack !== null && pack > 0 ? pack : null]; })),
      dataSource: "fixture", analysisId: `simulation:${runId}`, generatedAt,
    });
    advice.assumptions.push("Simulation advice uses nominal Forecast × BOM quantities from the existing Advice Contract. Colab's advice export additionally uses simulated handling loss and a different coverage/review window; advice parity with that export is not asserted.");
    return { ...base, status: advice.status === "calculated" ? "ready" : advice.status === "partial" ? "partial" : "forecast_ready_advice_blocked", advice, blockers: [...new Set(advice.warnings.filter(row => row.severity === "blocking").map(row => row.code))] };
  } catch { return { ...base, status: "forecast_ready_advice_blocked", advice: null, blockers: ["REFERENCE_ADVICE_SOURCES_INVALID"] }; }
}

/** Bounded POST handler shared by the authenticated Next route and tests. */
export async function handleReferenceSimulation(request: Request, dependencies: {
  auth: Pick<AuthPort, "getUser">; predict: (weeks: number, runId: string, signal: AbortSignal) => Promise<LocalV4Output>;
}) {
  const headers = { "Cache-Control": "private, no-store" };
  const identity = await verifyAuthenticatedUser(dependencies.auth);
  if (identity.status !== "authenticated") return Response.json({ error: identity.reason }, { status: identity.status === "error" ? 503 : 401, headers });
  try {
    if (request.method !== "POST" || request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "SIMULATION_REQUEST_REJECTED" }, { status: 400, headers });
    let body: { weeks: number };
    try {
      const raw = await request.text();
      if (raw.length > 1000) throw Error("BOUNDED_SIMULATION_REQUEST_REQUIRED");
      body = JSON.parse(raw);
    } catch { return Response.json({ error: "INVALID_SIMULATION_REQUEST" }, { status: 400, headers }); }
    if (!body || Object.keys(body).some(key => key !== "weeks") || !Number.isInteger(body.weeks) || body.weeks < 1 || body.weeks > 8) return Response.json({ error: "SIMULATION_WEEKS_1_TO_8_REQUIRED" }, { status: 400, headers });
    const runId = `simulation-${crypto.randomUUID()}`;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(300000)]);
    const output = await dependencies.predict(body.weeks, runId, signal);
    const result = prepareReferenceSimulation(output as ReferenceSimulationOutput, body.weeks, runId, new Date().toISOString());
    return Response.json(result, { headers });
  } catch { return Response.json({ error: "SIMULATION_INFERENCE_UNAVAILABLE", mode: "simulation", liveEnabled: false }, { status: 503, headers }); }
}

export function answerSimulationQuestion(result: SimulationResult | null, question: string, locale: AdviceLocale): SophieReply {
  const intent = classifySophieIntent(question), missing = locale === "th" ? "ยังไม่มีข้อมูลที่ตรวจสอบได้" : "No verified data is available yet.";
  const prefix = "SIMULATION · prepared Colab archive · local LightGBM V4 · nominal BOM advice";
  if (!result || result.mode !== "simulation" || result.liveEnabled !== false) return { intent, available: false, lines: [prefix, missing] };
  if (intent === "forecast") return { intent, available: true, adviceTopic: "all", lines: [prefix, `${result.forecast.run.horizonWeeks} weeks · 43 menus · ${result.forecast.forecasts.length} rows`, `${result.forecast.run.firstForecastWeek} – ${result.forecast.run.forecastEndDate}`] };
  const snapshot = result.advice ? adaptAdviceForMessenger(result.advice, locale, 2) : null;
  if (snapshot && (intent === "shortage" || intent === "surplus" || intent === "reorder")) {
    const cards = snapshot.cards.filter(card => card.kind === intent);
    return { intent, available: cards.some(card => card.certainty !== "unavailable"), adviceTopic: intent, lines: [prefix, ...(!cards.length ? [missing] : cards.slice(0, 5).flatMap(card => [`${card.title}: ${card.message}`, ...card.limitations]))] };
  }
  if (intent === "inventory" && result.advice) return { intent, available: true, lines: [prefix, `Snapshot ${result.advice.asOfDate}`, ...result.advice.ingredients.slice(0, 6).map(row => `${row.ingredientName ?? row.ingredientSkuId}: ${row.availableStock === null ? missing : new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(row.availableStock)} ${row.baseUnit ?? ""}`)] };
  return { intent, available: false, lines: [prefix, missing] };
}
