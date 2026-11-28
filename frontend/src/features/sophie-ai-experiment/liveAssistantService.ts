import { verifyAuthenticatedUser } from "../../lib/auth";
import { routeLiveAssistantIntent } from "./liveAssistantIntent";
import { addDays, calendarEvent, dateOnly, inventoryRecord, inventorySnapshot, knownMappings, mapColumns, menuRecord, normalizeUnit, requiredNumber, saleRecord, text, type Row } from "./supabaseDataAdapter";
import { createSupabaseForecastRepository, SupabaseReadError, type ReadQuery } from "./supabaseForecastRepository";
import { requireVerifiedPaginationKeys } from "./supabaseSchemaValidation";
import { classifyReadError } from "./supabaseLiveAccess";
import type { AssistantReadClient, LiveAssistantEvidence, LiveAssistantIntent, LiveAssistantReply, LiveAssistantRequest, LiveAssistantStatus } from "./liveAssistantContract";

class AssistantIssue extends Error { constructor(public code: string, public status: LiveAssistantStatus = "needs_data") { super(code); } }
function check(condition: unknown, code: string, status?: LiveAssistantStatus): asserts condition { if (!condition) throw new AssistantIssue(code, status); }
export { routeLiveAssistantIntent } from "./liveAssistantIntent";
function strictDate(value: string) { check(typeof value === "string" && dateOnly(value) === value, "DATE_ONLY_REQUIRED", "invalid_request"); return value; }
export function validateLiveAssistantRequest(request: LiveAssistantRequest, today: string) {
  check(request && typeof request.question === "string" && !!request.question.trim() && request.question.length <= 300, "QUESTION_REQUIRED_OR_TOO_LONG", "invalid_request");
  check(["live", "simulation"].includes(request.mode) && ["quantity", "revenue"].includes(request.metric), "EXPLICIT_MODE_AND_METRIC_REQUIRED", "invalid_request");
  strictDate(today); strictDate(request.asOfDate);
  check(request.mode === "simulation" ? typeof request.simulationId === "string" && !!request.simulationId.trim() && request.simulationId.length <= 100 : request.simulationId === undefined, "SIMULATION_NAMESPACE_REQUIRED", "invalid_request");
  if (request.storeId !== undefined) check(typeof request.storeId === "string" && !!request.storeId.trim() && request.storeId.length <= 100, "INVALID_STORE_SCOPE", "invalid_request");
  if (/(?:store|tenant|สาขา)\s+[A-Za-z0-9_-]+/i.test(request.question)) check(request.storeId, "EXPLICIT_STORE_SCOPE_REQUIRED");
  if (/รายได้|ยอดเงิน|revenue|income/i.test(request.question)) check(request.metric === "revenue", "QUESTION_METRIC_MISMATCH", "invalid_request");
  for (const range of [request.range, ...(request.compareRange ? [request.compareRange] : [])]) {
    check(range, "DATE_RANGE_REQUIRED", "invalid_request"); strictDate(range.from); strictDate(range.through);
    check(range.from <= range.through && range.through <= request.asOfDate && (Date.parse(range.through) - Date.parse(range.from)) / 86400000 < 31, "RANGE_MUST_BE_AT_MOST_31_DAYS_AND_NOT_AFTER_ASOF", "invalid_request");
  }
  check(request.mode !== "live" || request.asOfDate <= today, "FUTURE_DATASET_REQUIRES_SIMULATION", "invalid_request");
}
export async function answerLiveAssistant(input: { request: LiveAssistantRequest; today: string; client: AssistantReadClient; evidence: LiveAssistantEvidence; signal?: AbortSignal }): Promise<LiveAssistantReply> {
  const { request, evidence, client } = input;
  const result: LiveAssistantReply = {
    schemaVersion: "1.0.0", intent: routeLiveAssistantIntent(request?.question ?? ""), status: "needs_data", dataSource: "supabase", mode: request?.mode === "simulation" ? "simulation" : "live", asOfDate: request?.asOfDate ?? "", range: request?.range ?? { from: "", through: "" }, compareRange: request?.compareRange ?? null, simulationId: request?.simulationId ?? null, scope: { kind: "rls_visible", storeId: request?.storeId ?? null }, unit: "not_applicable", aggregation: "none", quality: { status: "blocked", codes: [], futureDataset: !!request?.asOfDate && request.asOfDate > input.today }, rows: [], comparison: null, read: { rows: 0, complete: false, method: "none" },
  };
  const fail = (status: LiveAssistantStatus, code: string) => ({ ...result, status, rows: [], comparison: null, read: { ...result.read, complete: false }, quality: { ...result.quality, status: "blocked" as const, codes: [code] } });
  const identity = await verifyAuthenticatedUser(client.auth);
  if (identity.status !== "authenticated") return fail(identity.status === "error" ? "connection_error" : "authentication_required", identity.reason);
  try {
    validateLiveAssistantRequest(request, input.today);
    check(evidence.datasetClassification !== "unknown" && !!evidence.classificationReference.trim(), "DATASET_CLASSIFICATION_NOT_VERIFIED");
    check(request.mode !== "live" || evidence.datasetClassification === "live", "SIMULATION_DATASET_CANNOT_BECOME_LIVE");
    if (request.asOfDate === input.today) result.quality.codes.push("CURRENT_DAY_COMPLETENESS_NOT_VERIFIED");
    async function bounded(table: "SKU" | "SKU_Master" | "Menu" | "POS" | "Promotion" | "Festival_Calendar", columns: readonly string[], filters: (query: ReadQuery) => ReadQuery = query => query) {
      check(columns.length && columns.every(column => typeof column === "string" && !/["\\\r\n]/.test(column)), "UNREVIEWED_COLUMN_IDENTIFIER", "schema_mismatch");
      let query = filters(client.from(table).select([...new Set(columns)].map(column => `"${column}"`).join(","), { count: "exact" }));
      if (request.storeId) { const column = evidence.storeColumns?.[table]; check(column && /^[A-Za-z_][A-Za-z0-9_]*$/.test(column), "STORE_SCOPE_MAPPING_NOT_VERIFIED"); query = query.eq(column, request.storeId); }
      if (input.signal) { check(query.abortSignal, "REQUEST_CANCELLATION_UNAVAILABLE", "schema_mismatch"); query = query.abortSignal(input.signal); }
      const response = await query.range(0, 999);
      if (response.error || (response.status ?? 200) >= 400 || response.status === 0) throw new AssistantIssue("READ_REJECTED", classifyReadError(response.status ?? 0, response.error?.code) as LiveAssistantStatus);
      check(Array.isArray(response.data) && Number.isSafeInteger(response.count) && response.count! >= 0, "INCOMPLETE_READ_METADATA", "invalid_data");
      check(response.count! <= 1000 && response.data.length === response.count, table === "POS" ? "POS_STABLE_KEY_OR_NARROWER_RANGE_REQUIRED" : "COMPLETE_BOUNDED_DATASET_REQUIRED");
      check(response.data.every(row => row && typeof row === "object" && columns.every(column => Object.hasOwn(row, column))), "MISSING_SELECTED_COLUMNS", "schema_mismatch");
      result.read.rows += response.data.length; result.read.method = "single_bounded_query"; result.read.complete = true;
      return response.data;
    }
    async function inventory() {
      result.unit = "per_item_base_unit"; result.aggregation = "exact_daily_closing_snapshot_no_cross_day_sum";
      const stockRows = await bounded("SKU", Object.values(knownMappings.SKU), query => query.eq("Date", request.asOfDate));
      check(stockRows.length, "NO_VISIBLE_EXACT_ASOF_SNAPSHOT", "empty_dataset");
      const masterMapping = { ingredientSkuId: "SKU_ID", name: "SKU_Name", baseUnit: "Base_Unit" };
      const masterRows = await bounded("SKU_Master", Object.values(masterMapping));
      check(masterRows.length, "NO_VISIBLE_INGREDIENT_MASTER", "empty_dataset");
      const masters = masterRows.map(row => mapColumns(row, masterMapping, Object.values(masterMapping)));
      const ids = masters.map(row => text(row.ingredientSkuId));
      check(new Set(ids).size === ids.length, "DUPLICATE_INGREDIENT_MASTER", "invalid_data");
      const scope = { asOfDate: request.asOfDate, today: input.today, mode: request.mode === "live" ? "live" as const : "historical_simulation" as const };
      const snapshot = inventorySnapshot(stockRows.map(row => inventoryRecord(mapColumns(row, knownMappings.SKU, Object.values(knownMappings.SKU)))), scope, ids);
      if (snapshot.status !== "ready") result.quality.codes.push("MISSING_MASTER_SKUS_IN_SNAPSHOT_NO_ZERO_FILL");
      return snapshot.items.map(item => {
        const master = masters.find(row => row.ingredientSkuId === item.ingredientSkuId);
        check(master && normalizeUnit(master.baseUnit) === item.baseUnit, "UNKNOWN_SKU_OR_UNIT_MISMATCH", "invalid_data");
        check(item.date === request.asOfDate, "ASOF_SNAPSHOT_MISMATCH", "invalid_data");
        return { id: item.ingredientSkuId, name: text(master.name), quantity: item.closingStock, unit: item.baseUnit };
      });
    }
    async function sales(range: LiveAssistantRequest["range"]) {
      const prep = evidence.preparation;
      check(prep?.pos && prep.schema.POS?.mapping && prep.coverage.complete && prep.coverage.reference.trim() && prep.pos.reference.trim(), "CANCEL_REFUND_AND_COVERAGE_RULES_NOT_VERIFIED");
      check(prep.datasetClassification === "live" || request.mode === "simulation", "SALES_DATASET_CLASSIFICATION_MISMATCH");
      check(prep.coverage.from <= range.from && prep.coverage.through >= range.through, "SALES_WINDOW_COVERAGE_NOT_VERIFIED");
      const metadata = prep.schema.POS, mapping = metadata.mapping!;
      check(prep.columnTypes.POS && metadata.columns.every(column => !!prep.columnTypes.POS![column]), "POS_SQL_TYPES_NOT_VERIFIED");
      const dateType = prep.columnTypes.POS![mapping.soldAt];
      check(metadata.dateStorage === "date" ? dateType === "date" : metadata.dateStorage === "timestamp" ? dateType === "timestamp without time zone" : metadata.dateStorage === "timestamptz" ? dateType === "timestamp with time zone" : metadata.dateStorage === "iso-date-text" && ["text", "character varying"].includes(dateType), "POS_DATE_STORAGE_SQL_TYPE_MISMATCH", "schema_mismatch");
      check(prep.pos.completedQuantityMeaning === "net-nonnegative" && prep.pos.completedStatuses.length && prep.pos.lineIdentityFields.length && [prep.pos.statusField, ...prep.pos.lineIdentityFields].every(field => mapping[field]), "POS_STATUS_OR_LINE_IDENTITY_NOT_VERIFIED");
      const statuses = [...prep.pos.completedStatuses, ...prep.pos.cancelledStatuses, ...prep.pos.refundStatuses];
      check(new Set(statuses).size === statuses.length, "AMBIGUOUS_POS_STATUS_RULES", "invalid_data");
      if (request.metric === "revenue") check(evidence.revenue?.meaning === "net-line-revenue" && evidence.revenue.reference.trim() && mapping[evidence.revenue.mappedField] && evidence.revenue.unit.trim(), "NET_REVENUE_MAPPING_AND_CURRENCY_NOT_VERIFIED");
      const menuRows = await bounded("Menu", Object.values(knownMappings.Menu));
      const menus = menuRows.map(row => menuRecord(mapColumns(row, knownMappings.Menu, Object.values(knownMappings.Menu))));
      check(menus.length && new Set(menus.map(row => row.menuSkuId)).size === menus.length, "MISSING_OR_DUPLICATE_MENU_CATALOG", "invalid_data");
      const seen = new Set<string>(), totals = new Map<string, number>();
      const consume = (rows: readonly Row[]) => {
        const completed: Row[] = [];
        for (const row of rows) {
          const day = dateOnly(row.soldAt);
          if (metadata.dateStorage === "iso-date-text" || metadata.dateStorage === "date") check(day === row.soldAt, "EXPECTED_DATE_ONLY_POS_VALUE", "invalid_data");
          check(day >= range.from && day <= range.through && day <= request.asOfDate, "POS_FUTURE_OR_OUTSIDE_RANGE", "invalid_data");
          const id = JSON.stringify(prep.pos.lineIdentityFields.map(field => { const value = row[field]; check(typeof value === "string" && !!value.trim() || typeof value === "number" && Number.isSafeInteger(value), "INVALID_POS_LINE_IDENTITY", "invalid_data"); return value; }));
          check(!seen.has(id), "DUPLICATE_POS_ORDER_LINE", "invalid_data"); seen.add(id);
          const status = text(row[prep.pos.statusField]);
          if (prep.pos.cancelledStatuses.includes(status)) continue;
          check(!prep.pos.refundStatuses.includes(status), "REFUND_RECONCILIATION_NOT_VERIFIED");
          check(prep.pos.completedStatuses.includes(status), "UNKNOWN_POS_STATUS");
          const sale = saleRecord(row); check(menus.some(menu => menu.menuSkuId === sale.menuSkuId), "MISSING_MENU_SKU_MAPPING", "invalid_data");
          const value = request.metric === "quantity" ? sale.quantity : requiredNumber(row[evidence.revenue!.mappedField], "net line revenue");
          totals.set(sale.menuSkuId, requiredNumber((totals.get(sale.menuSkuId) ?? 0) + value, "aggregated net sales")); completed.push(row);
        }
        return completed;
      };
      let keysVerified = false;
      try { requireVerifiedPaginationKeys(prep.schema, prep.keys, ["POS"]); keysVerified = true; } catch { /* Small complete single-query reads need no pagination key. */ }
      if (keysVerified && !request.storeId) {
        check(prep.snapshot.immutable && prep.snapshot.reference.trim(), "IMMUTABLE_SALES_REVISION_REQUIRED");
        const repository = createSupabaseForecastRepository(prep.schema, { asOfDate: request.asOfDate, today: input.today, mode: request.mode === "live" ? "live" : "historical_simulation" }, client, { pagination: "keyset", pageSize: 500, maxPages: 100, maxReadRows: 20000, signal: input.signal, transformSalesBatch: rows => { result.read.rows += rows.length; return consume(rows); } });
        for await (const batch of repository.streamSalesHistory(range.from, range.through)) { void batch; }
        result.read.method = "verified_keyset"; result.read.complete = true;
      } else {
        const dateColumn = mapping.soldAt;
        check(dateColumn && metadata.dateStorage, "POS_DATE_STORAGE_NOT_VERIFIED");
        const raw = await bounded("POS", [...new Set(Object.values(mapping))], query => {
          if (metadata.dateStorage === "date" || metadata.dateStorage === "iso-date-text") return query.gte(dateColumn, range.from).lte(dateColumn, range.through);
          const offset = metadata.dateStorage === "timestamptz" ? "+07:00" : "";
          return query.gte(dateColumn, `${range.from}T00:00:00${offset}`).lt(dateColumn, `${addDays(range.through, 1)}T00:00:00${offset}`);
        });
        consume(raw.map(row => mapColumns(row, mapping, metadata.columns)));
      }
      check(totals.size, "NO_VISIBLE_COMPLETED_SALES", "empty_dataset");
      result.quality.codes.push("OBSERVED_MENU_SCOPE_NO_ZERO_SALES_IMPUTATION");
      result.unit = request.metric === "quantity" ? "menu_units" : evidence.revenue!.unit;
      result.aggregation = request.metric === "quantity" ? "sum_verified_completed_net_quantity_by_menu_sku" : "sum_verified_net_line_revenue_by_menu_sku";
      return [...totals].map(([id, quantity]) => ({ id, name: menus.find(menu => menu.menuSkuId === id)!.name, quantity, unit: result.unit }));
    }
    if (result.intent === "forecast") throw new AssistantIssue("PYTHON_V4_INFERENCE_PENDING");
    if (result.intent === "unsupported" || result.intent === "menu_recommendation") throw new AssistantIssue("QUESTION_NOT_SUPPORTED_WITH_VERIFIED_DATA", "unsupported");
    if (result.intent === "reorder") { result.aggregation = "readiness_check"; throw new AssistantIssue("V4_FORECAST_BOM_PACK_SIZE_PENDING_PO_AND_TIMING_REQUIRED"); }
    if (result.intent === "inventory" || result.intent === "high_stock" || result.intent === "shortage") {
      const items = await inventory();
      if (result.intent === "shortage") {
        check(evidence.thresholds && items.every(item => { const rule = evidence.thresholds![item.id]; return rule && rule.reference.trim() && dateOnly(rule.knownOn) <= request.asOfDate && typeof rule.unit === "string" && rule.unit.trim() && normalizeUnit(rule.unit) === item.unit && typeof rule.minimum === "number" && Number.isFinite(rule.minimum) && rule.minimum >= 0; }), "LOW_STOCK_THRESHOLDS_NOT_VERIFIED");
        result.rows = items.filter(item => item.quantity < evidence.thresholds![item.id].minimum!).slice(0, 20).map(item => ({ ...item, details: [`Verified minimum: ${evidence.thresholds![item.id].minimum} ${item.unit}`, `Known on: ${evidence.thresholds![item.id].knownOn}`] })); result.aggregation = "closing_stock_below_verified_per_sku_threshold";
      } else if (result.intent === "high_stock") {
        result.rows = [...new Set(items.map(item => item.unit))].sort().flatMap(unit => items.filter(item => item.unit === unit).sort((a, b) => b.quantity - a.quantity || a.id.localeCompare(b.id)).slice(0, 5)).slice(0, 20);
        result.aggregation = "highest_closing_stock_within_each_base_unit_not_forecast_surplus";
      } else result.rows = items.sort((a, b) => a.id.localeCompare(b.id)).slice(0, 20);
      if (items.length > result.rows.length && result.intent !== "shortage") result.quality.codes.push("DISPLAY_LIMIT_APPLIED");
    } else if (result.intent === "top_selling" || result.intent === "low_selling" || result.intent === "sales_comparison") {
      const first = await sales(request.range);
      if (result.intent === "sales_comparison") {
        check(request.compareRange, "SECOND_DATE_RANGE_REQUIRED", "invalid_request"); const second = await sales(request.compareRange);
        const firstTotal = requiredNumber(first.reduce((sum, row) => sum + row.quantity, 0), "first total"), secondTotal = requiredNumber(second.reduce((sum, row) => sum + row.quantity, 0), "second total");
        const change = firstTotal - secondTotal, percentageChange = secondTotal === 0 ? null : change / secondTotal * 100;
        check(Number.isFinite(change) && (percentageChange === null || Number.isFinite(percentageChange)), "INVALID_COMPARISON_ARITHMETIC", "invalid_data");
        result.comparison = { firstTotal, secondTotal, change, percentageChange };
        if (secondTotal === 0) result.quality.codes.push("ZERO_BASE_PERCENTAGE_UNKNOWN");
        if (Date.parse(request.range.through) - Date.parse(request.range.from) !== Date.parse(request.compareRange.through) - Date.parse(request.compareRange.from)) result.quality.codes.push("UNEQUAL_PERIOD_LENGTHS_RAW_TOTALS_ONLY");
      } else result.rows = first.sort((a, b) => (result.intent === "top_selling" ? b.quantity - a.quantity : a.quantity - b.quantity) || a.id.localeCompare(b.id)).slice(0, 10);
    } else if (result.intent === "promotion" || result.intent === "festival") {
      const table = result.intent === "promotion" ? "Promotion" : "Festival_Calendar", meta = evidence.preparation?.schema[table];
      check(meta?.mapping && ["id", "startDate", "endDate", "knownOn", "menuSkuId"].every(field => meta.mapping![field] && meta.columns.includes(meta.mapping![field])), "EVENT_SCHEMA_AND_KNOWN_ON_NOT_VERIFIED", "schema_mismatch");
      const events = (await bounded(table, Object.values(meta.mapping))).map(row => calendarEvent(mapColumns(row, meta.mapping!, meta.columns))).filter(event => event.knownOn <= request.asOfDate && event.startDate <= request.range.through && event.endDate >= request.range.from);
      result.unit = "event"; result.aggregation = "known_on_asof_and_overlap_selected_window";
      result.rows = events.slice(0, 20).map(event => ({ id: event.id, name: event.id, quantity: null, unit: "event", details: [`Start: ${event.startDate}`, `End: ${event.endDate}`, `Known on: ${event.knownOn}`] }));
      if (!events.length) throw new AssistantIssue("NO_VISIBLE_KNOWN_EVENTS_IN_WINDOW", "empty_dataset");
    }
    result.quality.codes = [...new Set(result.quality.codes)];
    result.status = result.quality.codes.some(code => code !== "DISPLAY_LIMIT_APPLIED") ? "partial" : "success";
    result.quality.status = request.mode === "simulation" ? "simulation" : result.status === "partial" ? "partial" : "live_verified";
    return result;
  } catch (error) {
    if (error instanceof AssistantIssue) return fail(error.status, error.code);
    if (error instanceof SupabaseReadError) return fail(error.httpStatus !== undefined ? classifyReadError(error.httpStatus, error.code) as LiveAssistantStatus : error.kind === "permission" ? "permission_denied" : error.kind === "schema" ? "schema_mismatch" : "needs_data", "SALES_READ_OR_PAGINATION_FAILED");
    return fail(input.signal?.aborted ? "connection_error" : "invalid_data", input.signal?.aborted ? "REQUEST_CANCELLED_OR_TIMED_OUT" : "INVALID_MAPPING_QUANTITY_DATE_OR_SNAPSHOT");
  }
}
