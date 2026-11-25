import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyReadError, probeTableRead, type ProbeClient, type ProbeResponse, liveReadTables } from "./supabaseLiveAccess";
import { requireVerifiedPaginationKeys, rejectDuplicateSampleKeys, type SchemaEvidence } from "./supabaseSchemaValidation";
import { createForecastDataSourceProvider } from "./forecastDataSourceProvider";
import { createSupabaseForecastRepository, SupabaseReadError, type VerifiedSchema } from "./supabaseForecastRepository";
import { bomRecord, knownMappings, mapColumns } from "./supabaseDataAdapter";

function probe(response: ProbeResponse, throws = false) {
  const calls: { table: string; columns: string; limit: number }[] = [];
  const client: ProbeClient = { from(table) { return { select(columns) { return { limit(limit) { calls.push({ table, columns, limit }); return { abortSignal: async () => { if (throws) throw Error("network"); return response; } }; } }; } }; } };
  return { client, calls };
}
const menuProbe = () => probe({ status: 200, error: null, data: [{ SKU_ID: "SKU-M-A", SKU_Name: "Fixture" }], count: 1 });
const request = { mode: "live" as const, asOfDate: "2026-11-22", today: "2026-11-23", historyStart: "2026-11-16" };
function manifests() {
  const schema: VerifiedSchema = {}, evidence: SchemaEvidence = {};
  for (const table of liveReadTables) {
    const mapping = table in knownMappings ? knownMappings[table as keyof typeof knownMappings] : { id: "mock_event", startDate: "mock_start", endDate: "mock_end", knownOn: "mock_known", menuSkuId: "mock_menu" };
    schema[table] = { columns: [...Object.values(mapping), "mock_id"], uniqueKey: ["mock_id"], mapping, dateStorage: "iso-date-text" };
    evidence[table] = { table, schema: "public", columns: ["mock_id"], constraintName: "fixture_only_pkey", constraintType: "primary_key", allColumnsNotNull: true, schemaExportReference: "TEST FIXTURE ONLY; not production metadata", verifiedAt: "2026-11-23T09:00:00+07:00" };
  }
  return { schema, evidence };
}
function repositoryFixture(): ReturnType<typeof createSupabaseForecastRepository> {
  return {
    streamRawTable: async function* () {},
    getMenus: async () => [{ menuSkuId: "SKU-M-A", name: "Fixture" }],
    getBOM: async () => [{ menuSkuId: "SKU-M-A", ingredientSkuId: "I1", quantity: 0.2, unit: "kg", unitCost: null, extendedCost: null }],
    getSkuMaster: async () => [{ ingredientSkuId: "I1", name: "Fixture ingredient", baseUnit: "kg", leadDays: 1, safetyDays: 1, minimumPurchaseUnits: 1 }],
    getInventorySnapshot: async () => ({ asOfDate: request.asOfDate, status: "ready", missingSkuIds: [], items: [{ date: request.asOfDate, ingredientSkuId: "I1", closingStock: 5, baseUnit: "kg" }] }),
    getSalesHistory: async () => [{ date: "2026-11-16", menuSkuId: "SKU-M-A", quantity: 5, promotionId: null }],
    streamSalesHistory: async function* () {}, getPromotions: async () => [], getFestivalCalendar: async () => [], getPurchaseOrders: async () => [], getWeeklySummary: async () => [],
  };
}
function dependencies(repo = repositoryFixture()) {
  const { schema, evidence } = manifests();
  return { schema, keyEvidence: evidence, datasetClassification: "live" as const, probeClient: menuProbe().client, repositoryFactory: (() => repo) as typeof createSupabaseForecastRepository, coverage: { through: request.asOfDate, complete: true, posSemantics: "verified-completed-net-quantity" as const } };
}
test("read errors distinguish connection, auth, permission and schema; SQL permission code wins", async () => {
  for (const [status, code, expected] of [[0, "", "connection_error"], [401, "", "authentication_required"], [403, "", "permission_denied"], [401, "42501", "permission_denied"], [400, "42703", "schema_mismatch"], [404, "PGRST205", "schema_mismatch"]] as const) {
    assert.equal(classifyReadError(status, code), expected);
    assert.equal((await probeTableRead("Menu", probe({ status, error: { code }, data: null }).client)).status, expected);
  }
  assert.equal((await probeTableRead("Menu", probe({ status: 200, error: null, data: [] }, true).client)).status, "connection_error");
});
test("200 empty means no visible rows, never proves physical table emptiness or RLS", async () => {
  const result = await probeTableRead("Menu", probe({ status: 200, error: null, data: [], count: 0 }).client);
  assert.equal(result.status, "empty_dataset"); assert.equal(result.visibleCount, 0); assert.equal(result.rlsVerified, false);
  assert.match(result.reason, /not_proof/); assert.equal(result.columnSelectionAccepted, true);
});
test("diagnostic reads max one row and reports only schema shapes, not raw values", async () => {
  const m = menuProbe(), result = await probeTableRead("Menu", m.client);
  assert.equal(result.status, "success"); assert.equal(m.calls[0].limit, 1); assert.equal(result.rowsRead, 1);
  assert.equal(result.constraintsVerified, false); assert.doesNotMatch(JSON.stringify(result), /Fixture|SKU-M-A/);
  assert.equal((await probeTableRead("Menu", probe({ status: 200, error: null, data: [{}] }).client)).status, "schema_mismatch");
  assert.equal((await probeTableRead("Menu", probe({ status: 200, error: null, data: [{}, {}] }).client)).status, "schema_mismatch");
});
test("unique-key sample cannot authorize pagination; metadata evidence is mandatory", () => {
  const { schema, evidence } = manifests();
  rejectDuplicateSampleKeys([{ mock_id: 1 }], ["mock_id"]);
  assert.throws(() => requireVerifiedPaginationKeys(schema, {}, ["POS"]), /evidence/);
  requireVerifiedPaginationKeys(schema, evidence, liveReadTables);
  assert.throws(() => requireVerifiedPaginationKeys({ ...schema, POS: { ...schema.POS!, uniqueKey: ["Order_DateTime", "Menu_SKU_ID"] } }, evidence, ["POS"]));
  assert.throws(() => rejectDuplicateSampleKeys([{ k: 1 }, { k: 1 }], ["k"]), /Duplicate/);
  assert.throws(() => rejectDuplicateSampleKeys([{ k: null }], ["k"]), /Null/);
  assert.throws(() => rejectDuplicateSampleKeys([], []));
});
test("Live empty/permission errors never call Demo loader", async () => {
  let demoCalls = 0;
  for (const response of [{ status: 200, error: null, data: [], count: 0 }, { status: 403, error: { code: "42501" }, data: null }]) {
    const result = await createForecastDataSourceProvider({ datasetClassification: "live", probeClient: probe(response).client, demoLoader: () => { demoCalls++; throw Error(); } }).load(request);
    assert.ok(result.status === "empty_dataset" || result.status === "permission_denied"); assert.equal(result.source, "supabase");
  }
  assert.equal(demoCalls, 0);
});
test("explicit Demo uses the existing V4 fixture and never queries Supabase", async () => {
  const m = menuProbe(); const result = await createForecastDataSourceProvider({ probeClient: m.client }).load({ mode: "demo" });
  assert.equal(result.status, "ready"); assert.equal(result.mode, "demo"); assert.equal(result.source, "fixture"); assert.equal(m.calls.length, 0);
});
test("unknown dataset classification, Simulation namespace, future scope and broad windows fail closed", async () => {
  const m = menuProbe();
  assert.equal((await createForecastDataSourceProvider({ probeClient: m.client }).load(request)).status, "invalid_data");
  const provider = createForecastDataSourceProvider({ datasetClassification: "live", probeClient: m.client });
  assert.equal((await provider.load({ ...request, asOfDate: "2027-12-26" })).status, "invalid_data");
  assert.equal((await provider.load({ ...request, historyStart: "2025-01-01" })).status, "invalid_data");
  assert.equal((await createForecastDataSourceProvider({ datasetClassification: "simulation", probeClient: m.client }).load({ ...request, mode: "simulation" })).status, "invalid_data");
  assert.equal(m.calls.length, 0);
});
test("missing unique proof blocks repository calls even after a successful sample", async () => {
  let reads = 0;
  const result = await createForecastDataSourceProvider({ ...dependencies(), keyEvidence: {}, repositoryFactory: (() => { reads++; return repositoryFixture(); }) as typeof createSupabaseForecastRepository }).load(request);
  assert.equal(result.status, "schema_mismatch"); assert.equal(reads, 0);
});
test("normalized data feeds existing pipeline, separate Live and Simulation provenance", async () => {
  const deps = dependencies(), live = await createForecastDataSourceProvider(deps).load(request);
  assert.equal(live.status, "ready");
  if (live.status === "ready" && live.mode !== "demo") { assert.equal(live.preparation.sourceType, "model"); assert.equal(live.preparation.validation.inferenceReady, false); assert.equal(live.preparation.advice?.[0].pendingPurchaseOrderQuantity, null); }
  const simulation = await createForecastDataSourceProvider({ ...deps, datasetClassification: "simulation" }).load({ ...request, mode: "simulation", simulationId: "test-simulation" });
  assert.equal(simulation.status, "ready");
  if (simulation.status === "ready" && simulation.mode !== "demo") { assert.equal(simulation.simulationId, "test-simulation"); assert.equal(simulation.preparation.sourceType, "demo"); }
});
test("future sales/PO facts, missing stock, invalid quantities and unit mismatch never become ready", async () => {
  const cases = [
    { getSalesHistory: async () => [{ date: "2026-11-23", menuSkuId: "SKU-M-A", quantity: 5, promotionId: null }] },
    { getSalesHistory: async () => [{ date: "2026-11-16", menuSkuId: "SKU-M-A", quantity: NaN, promotionId: null }] },
    { getPurchaseOrders: async () => [{ batchId: "P1", ingredientSkuId: "I1", orderDate: "2026-11-20", receiptDate: "2026-11-24", quantityBase: 5, status: "unknown" }] },
    { getBOM: async () => [{ menuSkuId: "SKU-M-A", ingredientSkuId: "I1", quantity: 0.2, unit: "g", unitCost: null, extendedCost: null }] },
    { getInventorySnapshot: async () => ({ asOfDate: request.asOfDate, status: "missing" as const, missingSkuIds: ["I1"], items: [] }) },
  ];
  for (const patch of cases) assert.equal((await createForecastDataSourceProvider(dependencies({ ...repositoryFixture(), ...patch })).load(request)).status, "invalid_data");
  assert.throws(() => bomRecord(mapColumns({ Menu_SKU_ID: "SKU-M-A", Ingredient_SKU_ID: "I1", Quantity: "bad", UOM: "kg", "Unit_Cost ($)": null, "Extended_Cost ($)": null }, knownMappings.BOM, Object.values(knownMappings.BOM))));
});
test("repository auth and pagination-limit failures remain explicit after initial sample", async () => {
  for (const [error, status] of [[new SupabaseReadError("permission", "auth", 401), "authentication_required"], [new SupabaseReadError("limit", "limit"), "invalid_data"]] as const) {
    const repo = { ...repositoryFixture(), getSalesHistory: async () => { throw error; } };
    assert.equal((await createForecastDataSourceProvider(dependencies(repo)).load(request)).status, status);
  }
});
