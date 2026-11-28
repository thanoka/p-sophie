import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { prepareReferenceSimulation, handleReferenceSimulation, answerSimulationQuestion, type ReferenceSimulationOutput } from "./referenceSimulation";
import { SimulationResultsView } from "./SimulationForecastPanel";
import { adaptAdviceForMessenger } from "./adviceMessengerAdapter";
import type { IngredientAdvice } from "./suggestAdviceContract";
import { LanguageProvider } from "../../lib/language";
import { formatSimulationQuantity, simulationForecastView } from "./simulationPresentation";
import { AdviceMessengerCards } from "./AdviceMessengerCards";
import { ForecastSourceView, forecastSource, forecastSourceKey } from "./ForecastSourceView";
import { SharedSophieWorkspace } from "./SharedAnalysisProvider";
import { getForecastOutputMode, selectForecastOutputMode } from "./forecastOutputSelection";
import { SophieChatDemo } from "./SophieChatDemo";

const directory = resolve("../backend/runs/simulation-e2e-8w");
function output(): ReferenceSimulationOutput {
  return { ...JSON.parse(readFileSync(resolve(directory, "inference_report.json"), "utf8")), csv: readFileSync(resolve(directory, "forecast_future_weekly.csv"), "utf8") };
}
const run = () => prepareReferenceSimulation(output(), 8, "simulation-e2e-8w", "2026-11-24T12:00:00Z");
const auth = { async getUser() { return { data: { user: { id: "TEST-USER" } }, error: null }; } };

test("actual Python 8-week/43-menu output feeds advice without changing model quantities", () => {
  const result = run();
  assert.equal(result.mode, "simulation"); assert.equal(result.liveEnabled, false);
  assert.equal(result.forecast.forecasts.length, 344); assert.equal(result.forecast.run.horizonWeeks, 8);
  assert.equal(new Set(result.forecast.forecasts.map(row => row.menuSkuId)).size, 43);
  assert.ok(result.advice, result.blockers.join(",")); assert.equal(result.advice.completeDemand, true);
  assert.equal(result.advice.ingredients.length, 57);
  for (const ingredient of result.advice.ingredients) {
    const expected = ingredient.demand.contributions.reduce((sum, part) => sum + part.forecastQuantity * part.bomQuantity, 0);
    assert.ok(Math.abs(expected - ingredient.demand.quantity!) < 1e-7);
    assert.deepEqual(ingredient.pendingPurchaseOrder, { status: "unknown", quantityBase: null });
    assert.equal(ingredient.reorder.quantityBase, null); assert.equal(ingredient.reorder.netShortage, null);
  }
  assert.ok(result.advice.ingredients.some(row => row.shortage.quantity! > 0));
  assert.ok(result.advice.ingredients.some(row => row.surplus.quantity! > 0));
  assert.equal(result.parity.comparedWeeks, 4); assert.equal(result.parity.comparedRows, 172);
  assert.equal(result.parity.uncomparedLocalWeeks, 4); assert.equal(result.parity.maxAbsoluteError, 0);
});

test("simulation keeps unit alias stock quantities and does not invent pack or PO availability", () => {
  const source = output(), before = structuredClone(source.simulationSources);
  const result = prepareReferenceSimulation(source, 8, source.runId, "2026-11-24T12:00:00Z");
  assert.ok(result.advice);
  for (const raw of source.simulationSources.inventory) {
    const item: IngredientAdvice = result.advice.ingredients.find(row => row.ingredientSkuId === raw.ingredientSkuId)!;
    assert.equal(item.availableStock, raw.closingStock);
    if (raw.baseUnit === "piece") assert.equal(item.baseUnit, "pcs");
  }
  assert.deepEqual(source.simulationSources, before);
});

test("missing BOM, missing snapshot and unit mismatch retain existing advice guards", () => {
  for (const scenario of ["bom", "snapshot", "unit"] as const) {
    const value = output();
    if (scenario === "bom") value.simulationSources.bom = value.simulationSources.bom.filter(row => row.menuSkuId !== value.simulationSources.menus[0].menuSkuId);
    if (scenario === "snapshot") value.simulationSources.inventory = value.simulationSources.inventory.slice(1);
    if (scenario === "unit") value.simulationSources.bom[0].unit = "unverified-pack";
    const result = prepareReferenceSimulation(value, 8, value.runId, "2026-11-24T12:00:00Z");
    assert.equal(result.forecast.forecasts.length, 344); assert.notEqual(result.status, "ready");
    assert.ok(result.advice);
    assert.ok(result.advice.ingredients.every(row => row.reorder.quantityBase === null));
    assert.ok(result.advice.ingredients.every(row => row.surplus.quantity === null));
  }
});

test("invalid archive or duplicate snapshot blocks advice without substituting Demo sources", () => {
  for (const scenario of ["hash", "duplicate", "date"] as const) {
    const value = output();
    if (scenario === "hash") value.simulationSources.archiveSHA256 = "bad";
    if (scenario === "duplicate") value.simulationSources.inventory.push(value.simulationSources.inventory[0]);
    if (scenario === "date") value.simulationSources.asOfDate = "2026-11-22";
    const result = prepareReferenceSimulation(value, 8, value.runId, "2026-11-24T12:00:00Z");
    assert.equal(result.status, "forecast_ready_advice_blocked"); assert.equal(result.advice, null);
    assert.equal(result.forecast.forecasts.length, 344);
  }
});

test("model origin, run, horizon and parity mismatches are rejected", () => {
  for (const patch of [{ origin: "validated_live" }, { runId: "other" }, { rowCount: 343 }, { parity: { passed: false } }]) {
    const value = Object.assign(output(), patch) as ReferenceSimulationOutput;
    assert.throws(() => prepareReferenceSimulation(value, 8, "simulation-e2e-8w", "2026-11-24T12:00:00Z"));
  }
});

test("API denies unauthenticated/errors before calling Python, with no cached result", async () => {
  for (const getUser of [async () => ({ data: { user: null }, error: null }), async () => { throw Error("DO_NOT_ECHO"); }]) {
    let calls = 0;
    const response = await handleReferenceSimulation(new Request("http://localhost/api/forecast-data/simulation/", { method: "POST", body: '{"weeks":8}' }), { auth: { getUser }, predict: async () => { calls++; return output(); } });
    assert.ok([401, 503].includes(response.status)); assert.equal(calls, 0);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.doesNotMatch(await response.text(), /DO_NOT_ECHO|forecastQuantity/);
  }
});

test("API accepts only a bounded Simulation horizon, never live flags or arbitrary input", async () => {
  for (const body of [{ weeks: 0 }, { weeks: 9 }, { weeks: "8" }, { weeks: 8, mode: "live" }, { weeks: 8, path: "anything" }]) {
    let calls = 0;
    const response = await handleReferenceSimulation(new Request("http://localhost/api/forecast-data/simulation/", { method: "POST", body: JSON.stringify(body) }), { auth, predict: async () => { calls++; return output(); } });
    assert.equal(response.status, 400); assert.equal(calls, 0);
  }
});

test("API authenticated success reuses real output and failure returns a safe explicit error", async () => {
  const request = () => new Request("http://localhost/api/forecast-data/simulation/", { method: "POST", body: '{"weeks":8}' });
  const result = await handleReferenceSimulation(request(), { auth, predict: async (weeks, runId) => ({ ...output(), runId }) });
  assert.equal(result.status, 200); const payload = await result.json(); assert.equal(payload.mode, "simulation"); assert.equal(payload.forecast.forecasts.length, 344);
  const failed = await handleReferenceSimulation(request(), { auth, predict: async () => { throw Error("PRIVATE_PATH_AND_TOKEN"); } });
  assert.equal(failed.status, 503); assert.doesNotMatch(await failed.text(), /PRIVATE_PATH|forecastQuantity/);
});

test("Sophie uses engine quantities, preserves Unknown reorder and refuses unsupported data", () => {
  const result = run();
  const shortage = answerSimulationQuestion(result, "shortage", "en");
  const firstShortage = adaptAdviceForMessenger(result.advice!, "en", 2).cards.find(row => row.kind === "shortage")!;
  assert.ok(shortage.lines.some(line => line.includes(firstShortage.title) && line.includes(firstShortage.message)));
  const forecast = answerSimulationQuestion(result, "forecast", "en");
  assert.match(forecast.lines.join(" "), /SIMULATION.*8 weeks.*43 menus.*344/);
  assert.equal(answerSimulationQuestion(result, "reorder", "en").available, false);
  assert.equal(answerSimulationQuestion(result, "Which menus sell best?", "en").available, false);
  assert.equal(answerSimulationQuestion(result, "promotion", "en").available, false);
  assert.equal(answerSimulationQuestion(null, "forecast", "th").available, false);
  const ids = adaptAdviceForMessenger(result.advice!, "en").cards.map(row => row.adviceId);
  assert.equal(new Set(ids).size, ids.length);
});

test("Forecast UI renders Simulation, all 344 quantities, guard cards and no Demo History save", () => {
  const html = renderToStaticMarkup(<LanguageProvider initialLanguage="en"><SimulationResultsView result={run()} locale="en" /></LanguageProvider>);
  assert.match(html, /SIMULATION/); assert.match(html, /344/); assert.match(html, /Unknown/);
  assert.match(html, /SIMULATION advice cards/); assert.doesNotMatch(html, /V4 DEMO advice cards|Save Viewed to Demo History/);
  assert.equal((html.match(/<tr>/g) ?? []).length, 345);
});

test("display quantities use at most two decimals and leave raw forecasts/advice unchanged", () => {
  assert.equal(formatSimulationQuantity(1688.1680000000001), "1,688.17");
  assert.equal(formatSimulationQuantity(2.5), "2.5"); assert.equal(formatSimulationQuantity(0), "0");
  assert.equal(formatSimulationQuantity(null), "Unknown");
  const result = run(), before = JSON.stringify(result);
  const snapshot = adaptAdviceForMessenger(result.advice!, "en", 2);
  assert.doesNotMatch(snapshot.cards.map(row => [row.message, ...row.details].join(" ")).join(" "), /\d\.\d{3}/);
  renderToStaticMarkup(<LanguageProvider initialLanguage="en"><SimulationResultsView result={result} locale="en" /></LanguageProvider>);
  assert.equal(JSON.stringify(result), before);
});

test("menu filter projects eight raw weekly points without narrowing the original advice scope", () => {
  const result = run(), before = JSON.stringify(result), menuId = result.forecast.forecasts[0].menuSkuId;
  const view = simulationForecastView(result.forecast, menuId);
  assert.strictEqual(view, simulationForecastView(result.forecast, menuId));
  assert.strictEqual(simulationForecastView(result.forecast), simulationForecastView(result.forecast));
  assert.equal(view.rows.length, 8); assert.equal(view.points.length, 8); assert.equal(view.menus.length, 43);
  assert.equal(view.total, result.forecast.forecasts.filter(row => row.menuSkuId === menuId).reduce((sum, row) => sum + row.forecastQuantity, 0));
  assert.equal(result.advice!.menuScope.length, 43);
  assert.equal(JSON.stringify(result), before);
});

test("Unknown PO warnings collapse to one expandable summary and retain every advice ID", () => {
  const result = run(), snapshot = adaptAdviceForMessenger(result.advice!, "en", 2);
  const html = renderToStaticMarkup(<AdviceMessengerCards snapshot={snapshot} topic="reorder" sourceLabel="SIMULATION" summarizeUnknownPO />);
  assert.equal((html.match(/aria-label="Pending PO summary"/g) ?? []).length, 1);
  assert.match(html, /Review affected ingredients \(57\)/);
  assert.equal((html.match(/data-advice-id=/g) ?? []).length, snapshot.cards.filter(row => row.kind === "reorder" || row.kind === "data_quality").length);
  assert.match(html, /Exact reorder amounts remain unavailable/);
});

test("Thai presentation keeps readable labels rather than encoding placeholders", () => {
  const html = renderToStaticMarkup(<LanguageProvider initialLanguage="th"><SimulationResultsView result={run()} locale="th" /></LanguageProvider>);
  assert.match(html, /พยากรณ์รายสัปดาห์/);
  assert.match(html, /สต็อกและคำแนะนำ/);
  assert.match(html, /ดูวัตถุดิบที่ต้องตรวจ/);
  assert.doesNotMatch(html, /\?{3,}/);
});

test("integrated Forecast retains original layout classes and raw ranking totals", () => {
  const result = run(), before = JSON.stringify(result);
  const view = simulationForecastView(result.forecast);
  const html = renderToStaticMarkup(<LanguageProvider initialLanguage="en"><SimulationResultsView result={result} locale="en" forecastPage /></LanguageProvider>);
  assert.match(html, /class="hero"/); assert.match(html, /class="mainGrid forecastGrid"/);
  assert.match(html, /Highest projected demand/); assert.match(html, /by week start/);
  assert.match(html, /2027-12-26/); assert.match(html, /2028-02-20/);
  assert.match(html, /No comparable observed baseline/);
  assert.equal(view.ranking.length, 43);
  assert.ok(Math.abs(view.ranking.reduce((sum, item) => sum + item.quantity, 0) - view.total) < 1e-8);
  assert.equal(JSON.stringify(result), before);
});

test("Forecast source selection defaults safely and supports tab keyboard navigation", () => {
  for (const value of [undefined, "live", "demo", ["simulation"]]) assert.equal(forecastSource(value), "simulation");
  assert.equal(forecastSource("workspace"), "workspace");
  assert.equal(forecastSource("simulation"), "simulation");
  assert.equal(forecastSourceKey("ArrowRight", "workspace"), "simulation");
  assert.equal(forecastSourceKey("ArrowLeft", "simulation"), "workspace");
  assert.equal(forecastSourceKey("Home", "simulation"), "workspace");
  assert.equal(forecastSourceKey("End", "workspace"), "simulation");
  assert.equal(forecastSourceKey("Tab", "workspace"), null);
});

test("one output selection defaults to database Live and supports explicit legacy sources", () => {
  assert.equal(getForecastOutputMode(), "live");
  selectForecastOutputMode("demo"); assert.equal(getForecastOutputMode(), "demo");
  selectForecastOutputMode("live"); assert.equal(getForecastOutputMode(), "live");
  assert.throws(() => selectForecastOutputMode("unknown" as "demo"));
  assert.equal(getForecastOutputMode(), "live");
  selectForecastOutputMode("simulation"); assert.equal(getForecastOutputMode(), "simulation");
  selectForecastOutputMode("live");
});

test("Messenger defaults to database forecast and explicit Simulation keeps its forecast controls", () => {
  const render = (children: React.ReactNode) => renderToStaticMarkup(<LanguageProvider initialLanguage="en"><SharedSophieWorkspace>{children}</SharedSophieWorkspace></LanguageProvider>);
  const page = render(<ForecastSourceView initialSource="simulation"><span>EXPLICIT WORKSPACE DEMO</span></ForecastSourceView>);
  const messenger = render(<SophieChatDemo open onClose={() => {}} />);
  assert.match(page, /id="forecast-source-simulation"[^>]*aria-selected="true"/);
  assert.match(page, /Simulation forecast control/);
  assert.match(messenger, /data-source-mode="live"/);
  assert.match(messenger, /Database daily forecast/);
  for (const html of [page, messenger]) {
    assert.doesNotMatch(html, /DEMO — calculated advice from sample Forecast V4|LIVE VERIFIED/);
  }
});

test("one Forecast source panel is active; Workspace remains mounted and is not relabelled as model output", () => {
  for (const source of ["workspace", "simulation"] as const) {
    const html = renderToStaticMarkup(<LanguageProvider initialLanguage="en"><SharedSophieWorkspace><ForecastSourceView initialSource={source}><span>ORIGINAL WORKSPACE</span></ForecastSourceView></SharedSophieWorkspace></LanguageProvider>);
    assert.equal((html.match(/role="tabpanel"/g) ?? []).length, 2);
    assert.equal((html.match(/hidden=""/g) ?? []).length, 1);
    assert.match(html, /ORIGINAL WORKSPACE/); assert.match(html, /WORKSPACE DEMO/);
    assert.match(html, /Totals are not directly comparable/);
    assert.equal(html.includes('aria-label="Simulation forecast control"'), source === "simulation");
    assert.doesNotMatch(html, /Supabase Live forecast|Live verified/);
  }
});

test("Forecast page and Messenger presentation retain the same Simulation run, rows and advice IDs", () => {
  const result = run(), before = JSON.stringify(result);
  const render = (forecastPage: boolean) => renderToStaticMarkup(<LanguageProvider initialLanguage="en"><SimulationResultsView result={result} locale="en" forecastPage={forecastPage} /></LanguageProvider>);
  const page = render(true), messenger = render(false);
  for (const html of [page, messenger]) {
    assert.ok(html.includes(result.forecast.run.runId));
    assert.ok(html.includes(result.forecast.run.modelVersion));
    assert.ok(html.includes(result.forecast.run.dataAsOfDate));
    assert.ok(html.includes(result.forecast.run.firstForecastWeek));
    assert.ok(html.includes(result.forecast.run.forecastEndDate));
    assert.match(html, /menu units/);
  }
  assert.equal(page.match(/<tbody>[\s\S]*?<\/tbody>/)?.[0], messenger.match(/<tbody>[\s\S]*?<\/tbody>/)?.[0]);
  const ids = (html: string) => [...html.matchAll(/data-advice-id="([^"]+)"/g)].map(match => match[1]);
  assert.ok(ids(page).length > 0); assert.deepEqual(ids(page), ids(messenger));
  assert.equal(result.advice!.forecastRunId, result.forecast.run.runId);
  assert.equal(result.advice!.asOfDate, result.forecast.run.dataAsOfDate);
  assert.equal(JSON.stringify(result), before);
});

test("new Simulation runs get separate advice identities without replacing unavailable data with Demo answers", () => {
  const first = run(), value = output(); value.runId = "simulation-verification-second-run";
  const second = prepareReferenceSimulation(value, 8, value.runId, "2026-11-24T12:00:00Z");
  const firstCards = adaptAdviceForMessenger(first.advice!, "en", 2).cards;
  const secondCards = adaptAdviceForMessenger(second.advice!, "en", 2).cards;
  assert.deepEqual(first.forecast.forecasts, second.forecast.forecasts);
  assert.ok(firstCards.every(card => card.forecastRunId === first.forecast.run.runId));
  assert.ok(secondCards.every(card => card.forecastRunId === second.forecast.run.runId));
  const previousIds = new Set(firstCards.map(card => card.adviceId));
  assert.ok(secondCards.every(card => !previousIds.has(card.adviceId)));
  for (const source of [null, { ...second, mode: "live" } as unknown as typeof second]) {
    const answer = answerSimulationQuestion(source, "inventory", "en");
    assert.equal(answer.available, false);
    assert.doesNotMatch(answer.lines.join(" "), /Fixture Beef|Brioche Buns|LIVE VERIFIED/);
  }
});
