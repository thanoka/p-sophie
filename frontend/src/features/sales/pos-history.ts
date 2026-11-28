import { dateOnly, numeric, text, knownMappings, mapColumns } from "../sophie-ai-experiment/supabaseDataAdapter";
import { classifyReadError } from "../sophie-ai-experiment/supabaseLiveAccess";
import type { ReadClient } from "../sophie-ai-experiment/supabaseForecastRepository";
export const posPreviewLimit = 100;
export type PosHistoryRow = { soldAt: string; menuSkuId: string; quantity: number; promotionId: string | null };
export type PosHistory = { source: "supabase"; rows: PosHistoryRow[]; sampledRows: number; excludedFuture: number; invalidRows: number; truncated: boolean; complete: false; asOf: string };
/** Bounded RLS-visible preview. No pagination, unique-key claim, aggregation or Forecast input. */
export async function readPosHistory(client: ReadClient, now: Date, signal?: AbortSignal): Promise<PosHistory> {
  if (!Number.isFinite(now.valueOf())) throw Error("INVALID_ASOF");
  const mapping = knownMappings.POS;
  let query = client.from("POS").select(Object.values(mapping).map(c => `"${c}"`).join(","), { count: "exact" }).order("Order_DateTime", { ascending: false });
  if (signal && query.abortSignal) query = query.abortSignal(signal);
  const response = await query.range(0, posPreviewLimit - 1);
  if (response.error || (response.status ?? 200) >= 400) throw Error(classifyReadError(response.status ?? 0, response.error?.code));
  if (!Array.isArray(response.data) || response.data.length > posPreviewLimit || !Number.isSafeInteger(response.count) || response.count! < response.data.length) throw Error("INVALID_READ_METADATA");
  const result: PosHistory = { source: "supabase", rows: [], sampledRows: response.data.length, excludedFuture: 0, invalidRows: 0, truncated: response.count! > response.data.length, complete: false, asOf: now.toISOString() };
  for (const raw of response.data) {
    try {
      const row = mapColumns(raw, mapping, Object.values(mapping)), soldAt = text(row.soldAt);
      // Offset-free source semantics are not verified. Never invent an offset.
      if (!/(?:Z|[+-]\d{2}:?\d{2})$/.test(soldAt)) throw Error("TIMESTAMP_OFFSET_UNKNOWN");
      dateOnly(soldAt);
      const instant = Date.parse(soldAt);
      if (!Number.isFinite(instant)) throw Error("INVALID_TIMESTAMP");
      if (instant > now.valueOf()) { result.excludedFuture++; continue; }
      const quantity = numeric(row.quantity);
      if (quantity === null) throw Error("MISSING_QUANTITY");
      result.rows.push({ soldAt, menuSkuId: text(row.menuSkuId), quantity, promotionId: row.promotionId == null || row.promotionId === "" ? null : text(row.promotionId) });
    } catch { result.invalidRows++; }
  }
  return result;
}
