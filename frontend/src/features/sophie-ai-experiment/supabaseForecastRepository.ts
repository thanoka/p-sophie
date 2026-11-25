import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "../../lib/supabase";
import { addDays, bomRecord, calendarEvent, dateOnly, inventoryRecord, inventorySnapshot, knownMappings, mapColumns, menuRecord, purchaseOrderRecord, saleRecord, skuMasterRecord, validateScope, weeklySummaryRecord, type DataScope, type Row, type TableName } from "./supabaseDataAdapter";

export class SupabaseReadError extends Error {
  constructor(public readonly kind: "permission" | "query" | "schema" | "limit", message: string, public readonly httpStatus?: number, public readonly code?: string) { super(message); this.name = "SupabaseReadError"; }
}
export type VerifiedTable = {
  /** Exact schema metadata from an authorized Dashboard/OpenAPI inspection, not guessed aliases. */
  columns: readonly string[];
  /** A verified non-null unique key (including composite keys) for stable range ordering. */
  uniqueKey: readonly string[];
  mapping?: Readonly<Record<string, string>>;
  dateStorage?: "date" | "timestamp" | "timestamptz" | "iso-date-text";
};
export type VerifiedSchema = Partial<Record<TableName, VerifiedTable>>;
type Filter = { column: string; operator: "eq" | "gte" | "lte" | "lt"; value: string };
type QueryResult = { data: Row[] | null; error: { code?: string } | null; status?: number; count?: number | null };
// Narrow read-only surface: mocks and consumers cannot insert/update/delete through this interface.
export interface ReadQuery extends PromiseLike<QueryResult> {
  order(column: string, options: { ascending: boolean }): ReadQuery;
  range(from: number, to: number): ReadQuery;
  eq(column: string, value: string): ReadQuery;
  gte(column: string, value: string): ReadQuery;
  lte(column: string, value: string): ReadQuery;
  lt(column: string, value: string): ReadQuery;
  gt?(column: string, value: string): ReadQuery;
  or?(filters: string): ReadQuery;
  abortSignal?(signal: AbortSignal): ReadQuery;
}
export interface ReadClient { from(table: string): { select(columns: string, options: { count: "exact" }): ReadQuery } }
export type RepositoryOptions = {
  pageSize?: number; maxPages?: number; maxCollectedRows?: number;
  pagination?: "offset" | "keyset"; maxReadRows?: number; signal?: AbortSignal;
  /** Trusted integration hooks; never accept functions/mappings from Browser JSON. */
  inspectBatch?: (table: TableName, rows: readonly Row[]) => void;
  transformSalesBatch?: (rows: readonly Row[]) => Row[];
};
export function createSupabaseForecastRepository(schema: VerifiedSchema, scope: DataScope, suppliedClient?: ReadClient, options: RepositoryOptions = {}) {
  validateScope(scope);
  // Lazy: fixture tests never create a client or require environment credentials.
  const client = () => suppliedClient ?? getSupabaseClient() as unknown as ReadClient;
  const pageSize = options.pageSize ?? 500, maxPages = options.maxPages ?? 1000, maxCollectedRows = options.maxCollectedRows ?? 10000;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 1000 || !Number.isInteger(maxPages) || maxPages < 1 || !Number.isInteger(maxCollectedRows) || maxCollectedRows < 1) throw new Error("Invalid pagination limits");
  if (options.maxReadRows !== undefined && (!Number.isSafeInteger(options.maxReadRows) || options.maxReadRows < 1)) throw new Error("Invalid read budget");
  function binding(table: TableName) {
    const meta = schema[table];
    const mapping: Readonly<Record<string, string>> | undefined = meta?.mapping ?? (table in knownMappings ? knownMappings[table as keyof typeof knownMappings] : undefined);
    if (!meta || !mapping || !Object.keys(mapping).length || !meta.uniqueKey.length || meta.uniqueKey.some(key => !meta.columns.includes(key)) || Object.values(mapping).some(column => !meta.columns.includes(column))) throw new SupabaseReadError("schema", `Verified columns, mapping and unique ordering key required: ${table}`);
    return { meta, mapping };
  }
  async function* pages(table: TableName, filters: Filter[] = []) {
    const { meta, mapping } = binding(table);
    const columns = [...new Set([...Object.values(mapping), ...meta.uniqueKey])];
    // PostgREST identifier quoting preserves spaces, case, punctuation and dollar signs.
    if (columns.some(column => /["\\\r\n]/.test(column))) throw new SupabaseReadError("schema", `Column requires reviewed PostgREST escaping: ${table}`);
    const keyset = options.pagination === "keyset";
    if (keyset && meta.uniqueKey.some(key => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))) throw new SupabaseReadError("schema", "Keyset identifiers require reviewed simple column names");
    let offset = 0, expectedCount: number | null = null, cursor: Row | null = null;
    const seenKeys = new Set<string>();
    for (let page = 0; page < maxPages; page++) {
      let query = client().from(table).select(columns.map(column => `"${column}"`).join(","), { count: "exact" });
      for (const filter of filters) {
        if (!meta.columns.includes(filter.column)) throw new SupabaseReadError("schema", `Unverified filter column: ${table}`);
        query = query[filter.operator](filter.column, filter.value);
      }
      for (const column of meta.uniqueKey) query = query.order(column, { ascending: true });
      if (keyset && cursor) {
        // PostgREST quotes reserved characters in cursor values. The SDK URL-encodes them.
        const literal = (value: unknown) => {
          if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
          if (typeof value === "string" && value.length && !/[\r\n\0]/.test(value)) return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
          throw new SupabaseReadError("schema", "Unsafe/null cursor value; use exact string or safe integer keys");
        };
        if (!query.or) throw new SupabaseReadError("schema", "Client lacks keyset filter support");
        const position = cursor;
        const clauses = meta.uniqueKey.map((key, index) => {
          const terms = meta.uniqueKey.slice(0, index).map(previous => `${previous}.eq.${literal(position[previous])}`);
          terms.push(`${key}.gt.${literal(position[key])}`);
          return terms.length === 1 ? terms[0] : `and(${terms.join(",")})`;
        });
        query = query.or(clauses.join(","));
      }
      if (options.signal) {
        if (!query.abortSignal) throw new SupabaseReadError("schema", "Client lacks request cancellation support");
        query = query.abortSignal(options.signal);
      }
      const response = await query.range(keyset ? 0 : offset, (keyset ? 0 : offset) + pageSize - 1);
      if (response.error || (response.status ?? 200) >= 400) {
        const permission = response.status === 401 || response.status === 403 || response.error?.code === "42501";
        throw new SupabaseReadError(permission ? "permission" : "query", `${table}: ${permission ? "Read denied by credentials/RLS/grants; use fixtures, do not bypass permissions" : "Read failed; check verified schema and connection"}`, response.status, response.error?.code);
      }
      if (!Array.isArray(response.data) || !Number.isSafeInteger(response.count) || response.count! < 0) throw new SupabaseReadError("query", `${table}: Missing rows/count; completeness cannot be established`);
      const totalCount = response.count! + (keyset ? offset : 0);
      if (expectedCount !== null && expectedCount !== totalCount) throw new SupabaseReadError("query", `${table}: Data changed during pagination; retry a stable snapshot`);
      expectedCount = totalCount;
      if (options.maxReadRows !== undefined && totalCount > options.maxReadRows) throw new SupabaseReadError("limit", `${table}: Read budget exceeded; narrow scope or use an offline server batch job`);
      const rows = response.data;
      if (rows.length > pageSize) throw new SupabaseReadError("query", `${table}: Server exceeded requested batch size`);
      for (const row of rows) {
        const key = JSON.stringify(meta.uniqueKey.map(column => {
          if (row[column] == null || !["string", "number"].includes(typeof row[column]) || (typeof row[column] === "number" && !Number.isSafeInteger(row[column])) || (typeof row[column] === "string" && (!row[column].length || /[\r\n\0]/.test(row[column])))) throw new SupabaseReadError("schema", `${table}: Null/unsafe unique key`);
          return row[column];
        }));
        if (seenKeys.has(key)) throw new SupabaseReadError("query", `${table}: Duplicate pagination key; dataset changed or key is not unique`);
        seenKeys.add(key);
      }
      if (!rows.length && offset < expectedCount) throw new SupabaseReadError("query", `${table}: Incomplete pagination`);
      offset += rows.length;
      if (offset > expectedCount) throw new SupabaseReadError("query", `${table}: Inconsistent row count`);
      if (rows.length) {
        cursor = rows[rows.length - 1];
        const mapped = rows.map(row => mapColumns(row, mapping, meta.columns));
        options.inspectBatch?.(table, mapped);
        yield mapped;
      }
      if (offset === expectedCount) return; // Works even if server caps pages below requested size.
    }
    throw new SupabaseReadError("limit", `${table}: Page limit reached; use server-side batch processing`);
  }
  async function collect(table: TableName, filters: Filter[] = []) {
    const rows: Row[] = [];
    for await (const page of pages(table, filters)) {
      if (rows.length + page.length > maxCollectedRows) throw new SupabaseReadError("limit", `${table}: Collection limit; narrow date window or use streaming batches on a server`);
      rows.push(...page);
    }
    return rows;
  }
  function dateFilters(table: TableName, field: string, start: string, end: string): Filter[] {
    const { meta, mapping } = binding(table);
    if (!meta.dateStorage || !mapping[field]) throw new SupabaseReadError("schema", `Verified date storage required: ${table}`);
    if (meta.dateStorage === "iso-date-text" || meta.dateStorage === "date") return [{ column: mapping[field], operator: "gte", value: start }, { column: mapping[field], operator: "lte", value: end }];
    const offset = meta.dateStorage === "timestamptz" ? "+07:00" : "";
    return [{ column: mapping[field], operator: "gte", value: `${start}T00:00:00${offset}` }, { column: mapping[field], operator: "lt", value: `${addDays(end, 1)}T00:00:00${offset}` }];
  }
  async function* salesBatches(startDate: string, endDate: string) {
    const start = dateOnly(startDate), end = dateOnly(endDate);
    if (start > end || end > scope.asOfDate) throw new Error("Invalid sales window/future leakage");
    for await (const page of pages("POS", dateFilters("POS", "soldAt", start, end))) {
      const normalized = (options.transformSalesBatch ? options.transformSalesBatch(page) : page).map(saleRecord);
      if (normalized.some(row => row.date < start || row.date > end)) throw new Error("Sales outside requested window");
      yield normalized;
    }
  }
  return {
    streamRawTable: (table: TableName) => pages(table),
    getMenus: async () => (await collect("Menu")).map(menuRecord),
    getBOM: async () => (await collect("BOM")).map(bomRecord),
    getSkuMaster: async () => (await collect("SKU_Master")).map(skuMasterRecord),
    getInventorySnapshot: async (asOfDate: string, expectedSkuIds: readonly string[]) => {
      if (asOfDate !== scope.asOfDate) throw new Error("Snapshot as-of differs from repository scope");
      const rows = await collect("SKU", dateFilters("SKU", "date", asOfDate, asOfDate));
      return inventorySnapshot(rows.map(inventoryRecord), scope, expectedSkuIds);
    },
    // Bounded convenience method; large jobs MUST use the async batch iterator.
    getSalesHistory: async (start: string, end: string) => {
      const rows: ReturnType<typeof saleRecord>[] = [];
      for await (const batch of salesBatches(start, end)) {
        if (rows.length + batch.length > maxCollectedRows) throw new SupabaseReadError("limit", "POS: Use streamSalesHistory on a server for large datasets");
        rows.push(...batch);
      }
      return rows;
    },
    streamSalesHistory: salesBatches,
    getPromotions: async () => (await collect("Promotion")).map(calendarEvent).filter(event => event.knownOn <= scope.asOfDate),
    getFestivalCalendar: async () => (await collect("Festival_Calendar")).map(calendarEvent).filter(event => event.knownOn <= scope.asOfDate),
    getPurchaseOrders: async () => (await collect("Purchase_Orders", dateFilters("Purchase_Orders", "orderDate", "0001-01-01", scope.asOfDate))).map(purchaseOrderRecord),
    getWeeklySummary: async () => (await collect("Weekly_Summary", dateFilters("Weekly_Summary", "weekStart", "0001-01-01", addDays(scope.asOfDate, -6)))).map(weeklySummaryRecord),
  };
}

// A SupabaseClient can be injected without creating any additional SDK client.
export function asReadClient(client: SupabaseClient): ReadClient { return client as unknown as ReadClient; }
