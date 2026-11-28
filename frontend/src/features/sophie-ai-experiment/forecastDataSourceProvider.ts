import { loadForecastV4Demo } from "./forecastV4DemoData";
import type { ForecastV4Run } from "./forecastV4Contract";
import { dateOnly, validateScope } from "./supabaseDataAdapter";
import { createSupabaseForecastRepository, SupabaseReadError, type ReadClient, type VerifiedSchema } from "./supabaseForecastRepository";
import { prepareSupabaseForecastData } from "./supabaseForecastPreparation";
import { classifyReadError, probeTableRead, liveReadTables, type AccessStatus, type ProbeClient } from "./supabaseLiveAccess";
import { requireVerifiedPaginationKeys, type SchemaEvidence } from "./supabaseSchemaValidation";

export type SourceRequest = { mode: "demo" } | { mode: "live" | "simulation"; asOfDate: string; today: string; historyStart: string; simulationId?: string };
export type SourceFailureStatus = Exclude<AccessStatus, "success"> | "invalid_data";
type Preparation = ReturnType<typeof prepareSupabaseForecastData>;
export type SourceResult =
  | { status: "ready"; mode: "demo"; source: "fixture"; forecast: ForecastV4Run }
  | { status: "ready"; mode: "simulation" | "live"; source: "supabase"; simulationId: string | null; preparation: Preparation; purchaseOrders: Awaited<ReturnType<ReturnType<typeof createSupabaseForecastRepository>["getPurchaseOrders"]>> }
  | { status: SourceFailureStatus; mode: SourceRequest["mode"]; source: "supabase" | "fixture"; reason: string };
export interface SourceDependencies {
  schema?: VerifiedSchema;
  keyEvidence?: SchemaEvidence;
  /** Must be confirmed by the data owner; using Supabase does not establish Live data. */
  datasetClassification?: "unknown" | "live" | "simulation";
  coverage?: Parameters<typeof prepareSupabaseForecastData>[0]["coverage"];
  probeClient?: ProbeClient;
  readClient?: ReadClient;
  repositoryFactory?: typeof createSupabaseForecastRepository;
  demoLoader?: () => ForecastV4Run;
}
/** Opt-in orchestration only. Nothing imports this provider into Forecast/Messenger. */
export function createForecastDataSourceProvider(dependencies: SourceDependencies = {}) {
  return {
    async load(request: SourceRequest): Promise<SourceResult> {
      const fail = (status: SourceFailureStatus, reason: string): SourceResult => ({ status, mode: request.mode, source: request.mode === "demo" ? "fixture" : "supabase", reason });
      if (request.mode === "demo") {
        try {
          const forecast = (dependencies.demoLoader ?? loadForecastV4Demo)();
          if (forecast.run.sourceType !== "demo" || forecast.run.status !== "historical_synthetic_demo") return fail("invalid_data", "DEMO_SOURCE_MISMATCH");
          return { status: "ready", mode: "demo", source: "fixture", forecast };
        } catch { return fail("invalid_data", "INVALID_DEMO_FIXTURE"); }
      }
      if (!["live", "simulation"].includes(request.mode)) return fail("invalid_data", "EXPLICIT_SOURCE_MODE_REQUIRED");
      if (dependencies.datasetClassification !== request.mode) return fail("invalid_data", "DATASET_CLASSIFICATION_UNVERIFIED_OR_MISMATCHED");
      if (request.mode === "simulation" ? !request.simulationId?.trim() || request.simulationId !== request.simulationId.trim() : request.simulationId != null) return fail("invalid_data", "SIMULATION_NAMESPACE_REQUIRED_OR_MISMATCHED");
      const scope = { asOfDate: request.asOfDate, today: request.today, mode: request.mode === "live" ? "live" as const : "historical_simulation" as const };
      try {
        validateScope(scope); if (dateOnly(request.historyStart) !== request.historyStart) return fail("invalid_data", "DATE_ONLY_HISTORY_START_REQUIRED");
        if (request.historyStart > request.asOfDate || (Date.parse(request.asOfDate) - Date.parse(request.historyStart)) / 86400000 >= 56) return fail("invalid_data", "NARROW_WINDOW_OR_SERVER_BATCH_REQUIRED");
        if (new Date(request.asOfDate).getUTCDay() !== 0 || new Date(request.historyStart).getUTCDay() !== 1) return fail("invalid_data", "COMPLETE_MONDAY_SUNDAY_WINDOW_REQUIRED");
      } catch { return fail("invalid_data", "INVALID_SCOPE_OR_FUTURE_LEAKAGE"); }
      // One bounded sample is allowed before key verification. No paginated data
      // read begins without authoritative constraint evidence for every table.
      const access = await probeTableRead("Menu", dependencies.probeClient);
      if (access.status !== "success") return fail(access.status, access.reason);
      try { requireVerifiedPaginationKeys(dependencies.schema ?? {}, dependencies.keyEvidence ?? {}, liveReadTables); }
      catch { return fail("schema_mismatch", "VERIFIED_SCHEMA_AND_UNIQUE_KEYS_REQUIRED"); }
      if (!dependencies.coverage || dependencies.coverage.posSemantics !== "verified-completed-net-quantity" || !dependencies.coverage.complete || dependencies.coverage.through !== request.asOfDate) return fail("invalid_data", "POS_SEMANTICS_AND_COVERAGE_AUDIT_REQUIRED");
      try {
        const repository = (dependencies.repositoryFactory ?? createSupabaseForecastRepository)(dependencies.schema!, scope, dependencies.readClient, { pageSize: 500, maxCollectedRows: 10000 });
        const menus = await repository.getMenus();
        if (!menus.length) return fail("empty_dataset", "NO_VISIBLE_MENU_ROWS");
        const bom = await repository.getBOM(), skuMaster = await repository.getSkuMaster();
        if (!bom.length || !skuMaster.length) return fail("empty_dataset", "NO_VISIBLE_BOM_OR_SKU_MASTER_ROWS");
        const inventory = await repository.getInventorySnapshot(request.asOfDate, skuMaster.map(row => row.ingredientSkuId));
        if (inventory.status !== "ready") return fail("invalid_data", "MISSING_OR_STALE_INVENTORY_SNAPSHOT");
        const sales = await repository.getSalesHistory(request.historyStart, request.asOfDate);
        if (!sales.length) return fail("empty_dataset", "NO_VISIBLE_POS_ROWS");
        const promotions = await repository.getPromotions(), festivals = await repository.getFestivalCalendar(), purchaseOrders = await repository.getPurchaseOrders();
        if (purchaseOrders.some(row => row.orderDate > scope.asOfDate || (row.receiptDate !== null && row.receiptDate > scope.asOfDate))) return fail("invalid_data", "FUTURE_PO_FACTS_REQUIRE_KNOWN_ON_SEMANTICS");
        const preparation = prepareSupabaseForecastData({ scope, historyStart: request.historyStart, sales, menus, bom, skuMaster, inventory, promotions, festivals, coverage: dependencies.coverage });
        if (!preparation.validation.sourcesReady) return fail("invalid_data", "PREPARATION_QUALITY_GATES_FAILED");
        return { status: "ready", mode: request.mode, source: "supabase", simulationId: request.simulationId ?? null, preparation, purchaseOrders };
      } catch (error) {
        if (error instanceof SupabaseReadError) return fail(error.httpStatus !== undefined ? classifyReadError(error.httpStatus, error.code) : error.kind === "permission" ? "permission_denied" : error.kind === "schema" ? "schema_mismatch" : error.kind === "limit" ? "invalid_data" : "connection_error", error.kind === "limit" ? "PAGINATION_OR_COLLECTION_LIMIT_BATCH_REQUIRED" : "REPOSITORY_READ_FAILED");
        return fail("invalid_data", "INVALID_DATA_MAPPING_OR_SCOPE");
      }
    },
  };
}
