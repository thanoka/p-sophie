import { verifyAuthenticatedUser, type AuthPort } from "../../lib/auth";
import { createSupabaseForecastRepository, SupabaseReadError, type ReadClient } from "./supabaseForecastRepository";
import { requireVerifiedPaginationKeys } from "./supabaseSchemaValidation";
import { classifyReadError, liveReadTables } from "./supabaseLiveAccess";
import { addDays, contextFeatures, dateOnly, inventorySnapshot, normalizeUnit, prepareAdvice, requiredNumber, text, validateScope, weeklySales, type BomRecord, type Row, type TableName } from "./supabaseDataAdapter";
import type { PreparationEvidence, PreparationRequest, QualityIssue, WeeklyInputDraft } from "./authenticatedPreparationContract";

export class PreparationValidationError extends Error {
  constructor(public readonly code: string) { super(code); }
}
function requireCondition(condition: unknown, code: string): asserts condition { if (!condition) throw new PreparationValidationError(code); }
function strictDay(day: string) { requireCondition(dateOnly(day) === day, "DATE_ONLY_REQUIRED"); return day; }
export function bangkokToday(now: Date) { return dateOnly(now); }
export function validatePreparationRequest(request: PreparationRequest, today: string) {
  requireCondition(request.mode === "live" || request.mode === "simulation", "EXPLICIT_LIVE_OR_SIMULATION_REQUIRED");
  strictDay(today); strictDay(request.asOfDate); strictDay(request.historyStart);
  requireCondition(request.mode === "simulation" ? typeof request.simulationId === "string" && !!request.simulationId.trim() && request.simulationId === request.simulationId.trim() && request.simulationId.length <= 100 : request.simulationId === undefined, "INVALID_SIMULATION_NAMESPACE");
  const scope = { asOfDate: request.asOfDate, today, mode: request.mode === "live" ? "live" as const : "historical_simulation" as const };
  validateScope(scope);
  // Explicit feature-dependent history may exceed eight weeks (pre-promotion
  // baselines). Never silently expand a requested range. Existing row/page/read
  // budgets, schema evidence and complete coverage still apply server-side.
  requireCondition(request.historyStart <= request.asOfDate && (Date.parse(request.asOfDate) - Date.parse(request.historyStart)) / 86400000 <= 1827, "FEATURE_HISTORY_WINDOW_EXCEEDS_FIVE_YEARS");
  requireCondition(new Date(request.historyStart).getUTCDay() === 1 && new Date(request.asOfDate).getUTCDay() === 0, "COMPLETE_MONDAY_SUNDAY_WINDOW_REQUIRED");
  return scope;
}
export function validatePreparationEvidence(evidence: PreparationEvidence, request: PreparationRequest) {
  requireCondition(evidence.datasetClassification === request.mode, "DATASET_CLASSIFICATION_MISMATCH");
  requireCondition(evidence.reference.trim() && evidence.snapshot.immutable === true && evidence.snapshot.id.trim() && evidence.snapshot.reference.trim(), "IMMUTABLE_DATASET_REVISION_REQUIRED");
  requireVerifiedPaginationKeys(evidence.schema, evidence.keys, liveReadTables);
  for (const table of liveReadTables) {
    const meta = evidence.schema[table]!;
    requireCondition(meta.columns.every(column => typeof evidence.columnTypes[table]?.[column] === "string" && !!evidence.columnTypes[table]![column].trim()), "SQL_COLUMN_TYPES_REQUIRED");
    for (const column of meta.uniqueKey) requireCondition(/^[A-Za-z_][A-Za-z0-9_]*$/.test(column), "UNSUPPORTED_KEYSET_COLUMN_NAME");
  }
  for (const [table, field] of [["POS", "soldAt"], ["SKU", "date"], ["Purchase_Orders", "orderDate"]] as const) {
    const meta = evidence.schema[table]!;
    const column = meta.mapping?.[field] ?? ({ POS: "Order_DateTime", SKU: "Date", Purchase_Orders: "Order_Date" } as const)[table];
    const actual = evidence.columnTypes[table]![column];
    const compatible = meta.dateStorage === "date" ? actual === "date" : meta.dateStorage === "timestamp" ? actual === "timestamp without time zone" : meta.dateStorage === "timestamptz" ? actual === "timestamp with time zone" : meta.dateStorage === "iso-date-text" && ["text", "character varying"].includes(actual);
    requireCondition(compatible, "DATE_STORAGE_SQL_TYPE_MISMATCH");
  }
  requireCondition(evidence.coverage.complete && evidence.coverage.reference.trim() && strictDay(evidence.coverage.from) <= request.historyStart && strictDay(evidence.coverage.through) >= request.asOfDate, "WINDOW_COVERAGE_NOT_VERIFIED");
  const mapping = evidence.schema.POS!.mapping;
  const pos = evidence.pos;
  requireCondition(mapping && mapping[pos.statusField] && pos.lineIdentityFields.length && new Set(pos.lineIdentityFields).size === pos.lineIdentityFields.length && pos.lineIdentityFields.every(field => mapping[field]), "POS_STATUS_AND_LINE_IDENTITY_MAPPING_REQUIRED");
  requireCondition(pos.reference.trim() && pos.completedQuantityMeaning === "net-nonnegative" && pos.completedStatuses.length, "POS_NET_QUANTITY_SEMANTICS_REQUIRED");
  const statuses = [...pos.completedStatuses, ...pos.cancelledStatuses, ...pos.refundStatuses];
  requireCondition(statuses.every(value => typeof value === "string" && !!value.trim()) && new Set(statuses).size === statuses.length, "AMBIGUOUS_POS_STATUS_RULES");
  for (const table of ["Promotion", "Festival_Calendar"] as const) {
    const mapping = evidence.schema[table]?.mapping;
    requireCondition(mapping && ["id", "startDate", "endDate", "knownOn", "menuSkuId"].every(field => mapping[field]), "CALENDAR_KNOWN_ON_MAPPING_REQUIRED");
  }
}
/** No browser globals or writes. The authenticated request client must be injected. */
export async function prepareAuthenticatedForecastData(input: {
  request: PreparationRequest; today: string; client: ReadClient & { auth: Pick<AuthPort, "getUser"> };
  evidence?: PreparationEvidence | null; signal?: AbortSignal;
}) {
  const issues: QualityIssue[] = [];
  const audit = { posRowsRead: 0, completedRows: 0, cancelledRowsExcluded: 0, duplicateLines: 0, refundsBlocked: 0, unknownStatuses: 0, salesMin: null as string | null, salesMax: null as string | null, snapshotRows: 0, menuCount: 0, ingredientCount: 0, missingSkuWeeks: 0 };
  const base = { dataSource: "supabase" as const, mode: input.request.mode, simulationId: input.request.simulationId ?? null, asOfDate: input.request.asOfDate, timezone: "Asia/Bangkok", snapshotId: input.evidence?.snapshot.id ?? null };
  const failure = (status: string, code: string) => ({ ...base, status, audit, issues: [...issues, { code, severity: "blocker" as const }], modelInputDraft: null, validation: { forecastSourcesReady: false, adviceSourcesReady: false, inferenceReady: false } });
  const identity = await verifyAuthenticatedUser(input.client.auth);
  if (identity.status !== "authenticated") return failure(identity.status === "error" ? "connection_error" : "authentication_required", identity.reason);
  try {
    const scope = validatePreparationRequest(input.request, input.today);
    if (!input.evidence) return failure("schema_mismatch", "TRUSTED_SCHEMA_AND_SEMANTICS_EVIDENCE_MISSING");
    const evidence = input.evidence;
    validatePreparationEvidence(evidence, input.request);
    const posSeen = new Set<string>(), rawPO: Row[] = [];
    const transformSalesBatch = (rows: readonly Row[]) => rows.filter(row => {
      audit.posRowsRead++;
      const day = dateOnly(row.soldAt);
      requireCondition(day >= input.request.historyStart && day <= scope.asOfDate, "POS_OUTSIDE_WINDOW_OR_FUTURE");
      const lineKey = JSON.stringify(evidence.pos.lineIdentityFields.map(field => {
        const value = row[field]; requireCondition(typeof value === "string" && !!value.trim() || typeof value === "number" && Number.isSafeInteger(value), "INVALID_POS_LINE_IDENTITY"); return value;
      }));
      if (posSeen.has(lineKey)) { audit.duplicateLines++; throw new PreparationValidationError("DUPLICATE_ORDER_LINE"); }
      posSeen.add(lineKey);
      const status = text(row[evidence.pos.statusField]);
      if (evidence.pos.cancelledStatuses.includes(status)) { audit.cancelledRowsExcluded++; return false; }
      if (evidence.pos.refundStatuses.includes(status)) { audit.refundsBlocked++; throw new PreparationValidationError("REFUND_RECONCILIATION_REQUIRED"); }
      if (!evidence.pos.completedStatuses.includes(status)) { audit.unknownStatuses++; throw new PreparationValidationError("UNKNOWN_POS_STATUS"); }
      requiredNumber(row.quantity, "POS net quantity"); audit.completedRows++;
      audit.salesMin = audit.salesMin === null || day < audit.salesMin ? day : audit.salesMin;
      audit.salesMax = audit.salesMax === null || day > audit.salesMax ? day : audit.salesMax;
      return true;
    });
    const repository = createSupabaseForecastRepository(evidence.schema, scope, input.client, {
      pagination: "keyset", pageSize: 500, maxPages: 100, maxReadRows: 20000, maxCollectedRows: 5000,
      signal: input.signal, transformSalesBatch,
      inspectBatch: (table, rows) => { if (table === "Purchase_Orders") rawPO.push(...rows); },
    });
    const menus = await repository.getMenus(), bom = await repository.getBOM(), masters = await repository.getSkuMaster();
    requireCondition(menus.length && bom.length && masters.length, "EMPTY_REQUIRED_CATALOG");
    const menuIds = new Set(menus.map(row => row.menuSkuId)), masterIds = new Set(masters.map(row => row.ingredientSkuId));
    requireCondition(menuIds.size === menus.length && masterIds.size === masters.length, "DUPLICATE_MENU_OR_MASTER_ID");
    audit.menuCount = menus.length; audit.ingredientCount = masters.length;
    const bomKeys = new Set<string>();
    for (const line of bom) {
      requireCondition(menuIds.has(line.menuSkuId) && masterIds.has(line.ingredientSkuId), "MISSING_MENU_OR_INGREDIENT_SKU");
      const key = JSON.stringify([line.menuSkuId, line.ingredientSkuId]);
      requireCondition(!bomKeys.has(key), "DUPLICATE_BOM_LINE_REQUIRES_GRAIN_REVIEW"); bomKeys.add(key);
    }
    for (const id of menuIds) if (!bom.some(row => row.menuSkuId === id)) issues.push({ code: "MISSING_MENU_BOM", severity: "blocker", table: "BOM" });
    const stock = await repository.getInventorySnapshot(scope.asOfDate, [...masterIds]);
    audit.snapshotRows = stock.items.length;
    if (stock.status !== "ready") issues.push({ code: "MISSING_EXACT_ASOF_INVENTORY", severity: "blocker", table: "SKU", count: stock.missingSkuIds.length });
    const factor = (from: string, to: string) => {
      from = normalizeUnit(from); to = normalizeUnit(to);
      if (from === to) return 1;
      const matches = (evidence.conversions ?? []).filter(row => row.fromUnit === from && row.toUnit === to && strictDay(row.knownOn) <= scope.asOfDate);
      requireCondition(matches.length === 1 && matches[0].reference.trim() && Number.isFinite(matches[0].factor) && matches[0].factor > 0, "UNIT_CONVERSION_MISSING_OR_AMBIGUOUS");
      return matches[0].factor;
    };
    const normalizedBom: BomRecord[] = bom.map(row => {
      const baseUnit = masters.find(master => master.ingredientSkuId === row.ingredientSkuId)!.baseUnit;
      const conversion = factor(row.unit, baseUnit);
      const quantity = requiredNumber(row.quantity * conversion, "converted BOM quantity");
      requireCondition(quantity > 0, "INVALID_CONVERTED_BOM_QUANTITY");
      return { ...row, unit: baseUnit, quantity, unitCost: row.unitCost === null ? null : requiredNumber(row.unitCost / conversion, "converted unit cost") };
    });
    const normalizedStock = inventorySnapshot(stock.items.map(row => {
      const master = masters.find(master => master.ingredientSkuId === row.ingredientSkuId);
      requireCondition(master, "INVENTORY_REFERENCES_UNKNOWN_MASTER");
      return { ...row, baseUnit: master.baseUnit, closingStock: requiredNumber(row.closingStock * factor(row.baseUnit, master.baseUnit), "converted stock") };
    }), scope, [...masterIds]);
    const weekly = new Map<string, WeeklyInputDraft["historyWeekly"][number]>();
    for await (const batch of repository.streamSalesHistory(input.request.historyStart, scope.asOfDate)) {
      for (const row of weeklySales(batch, menus, scope)) {
        const key = `${row.week_start}:${row.sku_id}`, previous = weekly.get(key);
        weekly.set(key, { ...row, target_qty: requiredNumber((previous?.target_qty ?? 0) + row.target_qty, "weekly net quantity") });
      }
    }
    requireCondition(audit.completedRows > 0, "EMPTY_COMPLETED_POS_WINDOW");
    for (let week = input.request.historyStart; week <= addDays(scope.asOfDate, -6); week = addDays(week, 7)) for (const id of menuIds) if (!weekly.has(`${week}:${id}`)) audit.missingSkuWeeks++;
    if (audit.missingSkuWeeks) issues.push({ code: "MISSING_SKU_WEEK_NO_ZERO_IMPUTATION", severity: "blocker", table: "POS", count: audit.missingSkuWeeks });
    const promotions = await repository.getPromotions(), festivals = await repository.getFestivalCalendar();
    requireCondition([...promotions, ...festivals].every(row => row.menuSkuId === null || menuIds.has(row.menuSkuId)), "CALENDAR_REFERENCES_UNKNOWN_MENU");
    await repository.getPurchaseOrders(); // Parser validates actual mapped PO rows; additional semantics below remain explicit.
    requireCondition(rawPO.every(row => dateOnly(row.orderDate) <= scope.asOfDate), "FUTURE_PO_ORDER_FACT");
    requireCondition(rawPO.every(row => masterIds.has(text(row.ingredientSkuId))), "PO_REFERENCES_UNKNOWN_INGREDIENT");
    const pending = new Map<string, { status: "known" | "unknown"; quantity: number | null }>();
    for (const id of masterIds) pending.set(id, { status: "unknown", quantity: null });
    const poRule = evidence.pendingPO;
    if (poRule) {
      const mapping = evidence.schema.Purchase_Orders!.mapping;
      requireCondition(poRule.quantityMeaning === "remaining-in-sku-master-base-unit" && poRule.reference.trim() && strictDay(poRule.completeAsOf) === scope.asOfDate && mapping && [poRule.statusField, poRule.pendingQuantityField, poRule.knownOnField].every(field => mapping[field]), "PO_ASOF_SEMANTICS_NOT_VERIFIED");
      for (const id of masterIds) pending.set(id, { status: "known", quantity: 0 });
      for (const row of rawPO) {
        const id = text(row.ingredientSkuId); requireCondition(masterIds.has(id), "PO_REFERENCES_UNKNOWN_INGREDIENT");
        const knownOn = dateOnly(row[poRule.knownOnField]), status = text(row[poRule.statusField]);
        const meaning = Object.hasOwn(poRule.statusMeaning, status) ? poRule.statusMeaning[status] : undefined;
        if (!meaning || !["pending", "closed", "cancelled"].includes(meaning) || knownOn > scope.asOfDate) { pending.set(id, { status: "unknown", quantity: null }); continue; }
        if (meaning === "pending") {
          const current = pending.get(id)!;
          const quantity = requiredNumber(row[poRule.pendingQuantityField], "remaining PO base quantity");
          if (current.status === "known") current.quantity = requiredNumber(current.quantity! + quantity, "total pending PO quantity");
        }
      }
    }
    if ([...pending.values()].some(row => row.status === "unknown")) issues.push({ code: "PENDING_PO_UNKNOWN", severity: "warning", table: "Purchase_Orders" });
    const advice = normalizedStock.status === "ready" ? prepareAdvice(normalizedBom, masters, normalizedStock).map(row => {
      const pack = evidence.packs?.[row.ingredientSkuId];
      const validPack = pack && strictDay(pack.knownOn) <= scope.asOfDate && pack.reference.trim() && typeof pack.baseUnit === "string" && pack.baseUnit.trim() && normalizeUnit(pack.baseUnit) === row.baseUnit && pack.purchaseUnit.trim() && Number.isFinite(pack.baseUnitsPerPurchaseUnit) && pack.baseUnitsPerPurchaseUnit > 0 && pack.baseUnitsPerPurchaseUnit <= Number.MAX_SAFE_INTEGER;
      if (!validPack) issues.push({ code: "PACK_SIZE_UNKNOWN", severity: "warning", table: "SKU_Master" });
      const po = pending.get(row.ingredientSkuId)!;
      return { ...row, pendingPurchaseOrderStatus: po.status, pendingPurchaseOrderQuantity: po.quantity, purchaseUnit: validPack ? pack.purchaseUnit : null, baseUnitsPerPurchaseUnit: validPack ? pack.baseUnitsPerPurchaseUnit : null };
    }) : null;
    const uniqueIssues = [...new Map(issues.map(issue => [`${issue.code}:${issue.table ?? ""}`, issue])).values()];
    const ready = !uniqueIssues.some(row => row.severity === "blocker");
    return {
      ...base, status: ready && !uniqueIssues.length ? "ready" : "incomplete", audit, issues: uniqueIssues,
      coverage: { declared: evidence.coverage, observedSales: { from: audit.salesMin, through: audit.salesMax }, observedInventory: { asOfDate: scope.asOfDate, status: normalizedStock.status, expectedSkus: masterIds.size, visibleSkus: normalizedStock.items.length } },
      modelInputDraft: { dataAsOfDate: scope.asOfDate, historyWeekly: [...weekly.values()].sort((a, b) => a.week_start.localeCompare(b.week_start) || a.sku_id.localeCompare(b.sku_id)) } satisfies WeeklyInputDraft,
      cleaningAudit: { mode: input.request.mode, quantityMeaning: "team-confirmed-net-nonnegative" as const, rulesReference: evidence.pos.reference, sourceRowsRead: audit.posRowsRead, cancelledRowsExcluded: audit.cancelledRowsExcluded, refundRowsBlocked: audit.refundsBlocked, duplicateLines: audit.duplicateLines, missingSkuWeeks: audit.missingSkuWeeks, historyStart: input.request.historyStart, rowsSilentlyDiscarded: 0 },
      inventory: normalizedStock, normalizedBom, advice,
      context: { promotions: contextFeatures(promotions, addDays(scope.asOfDate, 1), scope), festivals: contextFeatures(festivals, addDays(scope.asOfDate, 1), scope) },
      validation: { forecastSourcesReady: ready, adviceSourcesReady: ready && advice !== null && !uniqueIssues.length, inferenceReady: false, inferenceBlocker: "PYTHON_FEATURE_BUILDER_MODEL_METADATA_AND_SIX_RAW_CONTEXT_TABLES_REQUIRED" },
    };
  } catch (error) {
    if (error instanceof SupabaseReadError) return failure(error.httpStatus !== undefined ? classifyReadError(error.httpStatus, error.code) : error.kind === "permission" ? "permission_denied" : error.kind === "schema" ? "schema_mismatch" : error.kind === "limit" ? "limit_exceeded" : "invalid_data", error.kind === "limit" ? "READ_BUDGET_OR_PAGE_LIMIT_EXCEEDED" : "REPOSITORY_READ_FAILED");
    return failure(error instanceof PreparationValidationError ? "blocked" : "invalid_data", error instanceof PreparationValidationError ? error.code : "INVALID_MAPPING_DATE_QUANTITY_OR_SNAPSHOT");
  }
}
