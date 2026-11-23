import { getSupabaseClient } from "../../lib/supabase";
import { knownMappings, type Row, type TableName } from "./supabaseDataAdapter";

export const liveReadTables = ["Menu", "BOM", "POS", "SKU", "SKU_Master", "Promotion", "Festival_Calendar", "Purchase_Orders"] as const;
export type AccessStatus = "connection_error" | "authentication_required" | "permission_denied" | "empty_dataset" | "schema_mismatch" | "success";
export type ProbeResponse = { data: Row[] | null; error: { code?: string } | null; status: number; count?: number | null };
export interface ProbeClient {
  from(table: string): { select(columns: string, options: { count: "exact" }): { limit(count: number): { abortSignal(signal: AbortSignal): PromiseLike<ProbeResponse> } } };
}
export interface ReadAccessReport {
  table: TableName;
  status: AccessStatus;
  httpStatus: number;
  reason: string;
  rowsRead: number;
  visibleCount: number | null;
  selectedColumns: readonly string[] | "*";
  columnSelectionAccepted: boolean;
  observedColumns: string[];
  observedTypes: Record<string, string>;
  constraintsVerified: false;
  rlsVerified: false;
}
export function classifyReadError(status: number, code?: string): Exclude<AccessStatus, "success" | "empty_dataset"> {
  if (code === "42501" || status === 403) return "permission_denied";
  if (status === 401 || code === "PGRST301" || code === "PGRST302" || code === "PGRST303") return "authentication_required";
  if (status === 0 || status >= 500 || status === 408 || status === 429) return "connection_error";
  return "schema_mismatch";
}
export function checkedExistingSupabaseClient(): ProbeClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || new URL(url).hostname !== "hgzmglxmismrwvolvrpk.supabase.co" || !key?.startsWith("sb_publishable_")) throw new Error("Expected project and publishable client configuration required");
  return getSupabaseClient() as unknown as ProbeClient;
}
/** A bounded diagnostic, not a dataset loader. A single sample cannot prove uniqueness. */
export async function probeTableRead(table: typeof liveReadTables[number], suppliedClient?: ProbeClient): Promise<ReadAccessReport> {
  const mapping = table in knownMappings ? knownMappings[table as keyof typeof knownMappings] : undefined;
  const columns = mapping ? [...new Set(Object.values(mapping))] : "*" as const;
  const base: ReadAccessReport = { table, status: "connection_error", httpStatus: 0, reason: "read_not_completed", rowsRead: 0, visibleCount: null, selectedColumns: columns, columnSelectionAccepted: false, observedColumns: [], observedTypes: {}, constraintsVerified: false, rlsVerified: false };
  let client: ProbeClient;
  try { client = suppliedClient ?? checkedExistingSupabaseClient(); }
  catch { return { ...base, status: "schema_mismatch", reason: "invalid_project_or_publishable_client_configuration" }; }
  try {
    const selection = columns === "*" ? "*" : columns.map(column => `"${column}"`).join(",");
    const response = await client.from(table).select(selection, { count: "exact" }).limit(1).abortSignal(AbortSignal.timeout(5000));
    base.httpStatus = response.status;
    if (response.error || response.status >= 400 || response.status === 0) return { ...base, status: classifyReadError(response.status, response.error?.code), reason: "read_rejected" };
    if (!Array.isArray(response.data) || response.data.length > 1) return { ...base, status: "schema_mismatch", reason: "invalid_bounded_read_response" };
    base.columnSelectionAccepted = columns !== "*";
    base.visibleCount = typeof response.count === "number" ? response.count : null;
    if (!response.data.length) return { ...base, status: "empty_dataset", reason: "no_visible_rows_not_proof_of_empty_table" };
    const row = response.data[0];
    if (!row || typeof row !== "object" || (columns !== "*" && columns.some(column => !Object.hasOwn(row, column)))) return { ...base, status: "schema_mismatch", reason: "missing_selected_columns" };
    return { ...base, status: "success", reason: "one_visible_sample_not_full_data_validation", rowsRead: 1, observedColumns: Object.keys(row), observedTypes: Object.fromEntries(Object.entries(row).map(([column, value]) => [column, value === null ? "null" : Array.isArray(value) ? "array" : typeof value])) };
  } catch { return { ...base, reason: "network_or_timeout_failure" }; }
}
export async function probeLiveReadAccess(client?: ProbeClient) {
  const reports: ReadAccessReport[] = [];
  for (const table of liveReadTables) reports.push(await probeTableRead(table, client));
  return reports;
}
