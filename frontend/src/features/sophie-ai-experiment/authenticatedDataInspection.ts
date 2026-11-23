import { verifyAuthenticatedReads } from "../../lib/auth-read-access";
import type { AuthPort } from "../../lib/auth";
import { classifyReadError, type ProbeClient } from "./supabaseLiveAccess";
import type { ReadClient } from "./supabaseForecastRepository";
import { dateOnly } from "./supabaseDataAdapter";

/** Values returned are dates/counts/schema shapes only, never raw business or personal rows. */
export async function inspectAuthenticatedData(client: ReadClient & { auth: Pick<AuthPort, "getUser"> }, signal?: AbortSignal) {
  const access = await verifyAuthenticatedReads(client as unknown as ProbeClient & { auth: Pick<AuthPort, "getUser"> });
  if (!access.authenticated) return { status: "authentication_required", access, ranges: [] };
  const ranges = [];
  for (const [table, column] of [["POS", "Order_DateTime"], ["SKU", "Date"]] as const) {
    const endpoints: { status: string; day: string | null }[] = [];
    for (const ascending of [true, false]) {
      try {
        let query = client.from(table).select(`"${column}"`, { count: "exact" }).order(column, { ascending });
        if (signal) {
          if (!query.abortSignal) throw Error("Request cancellation unavailable");
          query = query.abortSignal(signal);
        }
        const response = await query.range(0, 0);
        if (response.error || (response.status ?? 200) >= 400) endpoints.push({ status: classifyReadError(response.status ?? 0, response.error?.code), day: null });
        else if (!response.data?.length) endpoints.push({ status: "empty_dataset", day: null });
        else if (response.data.length !== 1) endpoints.push({ status: "schema_mismatch", day: null });
        else endpoints.push({ status: "success", day: dateOnly(response.data[0][column]) });
      } catch { endpoints.push({ status: signal?.aborted ? "connection_error" : "invalid_data", day: null }); }
    }
    ranges.push({ table, column, minimum: endpoints[0], maximum: endpoints[1], visibleRows: access.reports.find(row => row.table === table)?.visibleCount ?? null, coverageVerified: false });
  }
  return { status: "inspection_only", access, ranges, databaseConstraintsVerified: false, sqlColumnTypesVerified: false, preparationReady: false, reason: "TRUSTED_SCHEMA_AND_SEMANTICS_EVIDENCE_MISSING" };
}
