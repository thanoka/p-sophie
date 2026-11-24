import { addDays, dateOnly } from "./supabaseDataAdapter";
import type { LiveAssistantReply, LiveAssistantRequest } from "./liveAssistantContract";
import { routeLiveAssistantIntent } from "./liveAssistantIntent";

export type AssistantFilters = { asOfDate: string; from: string; through: string; compareFrom: string; compareThrough: string; metric: "quantity" | "revenue" };
export function defaultAssistantFilters(today = dateOnly(new Date())): AssistantFilters {
  const asOfDate = addDays(today, -1);
  return { asOfDate, from: addDays(asOfDate, -6), through: asOfDate, compareFrom: addDays(asOfDate, -13), compareThrough: addDays(asOfDate, -7), metric: "quantity" };
}
export function changeAssistantAsOf(filters: AssistantFilters, asOfDate: string): AssistantFilters { return { ...defaultAssistantFilters(addDays(asOfDate, 1)), metric: filters.metric }; }
export function buildLiveAssistantRequest(question: string, mode: "live" | "simulation", filters: AssistantFilters): LiveAssistantRequest {
  const intent = routeLiveAssistantIntent(question);
  const relative = question.match(/(?:^|\D)(\d{1,3})\s*(?:วันที่ผ่านมา|วันล่าสุด|days?)/i);
  const days = relative ? Number(relative[1]) : null;
  const range = ["inventory", "shortage", "high_stock"].includes(intent) ? { from: filters.asOfDate, through: filters.asOfDate } : days !== null ? { from: addDays(filters.asOfDate, 1 - days), through: filters.asOfDate } : { from: filters.from, through: filters.through };
  return { question: question.trim().slice(0, 300), mode, asOfDate: filters.asOfDate, range, ...(intent === "sales_comparison" ? { compareRange: { from: filters.compareFrom, through: filters.compareThrough } } : {}), metric: /รายได้|ยอดเงิน|revenue|income/i.test(question) ? "revenue" : filters.metric, ...(mode === "simulation" ? { simulationId: `supabase-simulation:${filters.asOfDate}` } : {}) };
}
export type AssistantClientResult = { status: "ready"; reply: LiveAssistantReply } | { status: "error"; code: "AUTHENTICATION_REQUIRED" | "PERMISSION_DENIED" | "API_UNAVAILABLE" | "INVALID_RESPONSE" | "CANCELLED" };
const statuses = ["success", "partial", "needs_data", "empty_dataset", "authentication_required", "permission_denied", "connection_error", "schema_mismatch", "invalid_request", "invalid_data", "unsupported"];
export function isMatchingAssistantReply(value: unknown, request: LiveAssistantRequest): value is LiveAssistantReply {
  if (!value || typeof value !== "object") return false;
  const result = value as LiveAssistantReply;
  if (result.schemaVersion !== "1.0.0" || result.dataSource !== "supabase" || result.mode !== request.mode || result.intent !== routeLiveAssistantIntent(request.question) || result.asOfDate !== request.asOfDate || result.range?.from !== request.range.from || result.range?.through !== request.range.through || result.simulationId !== (request.simulationId ?? null) || !statuses.includes(result.status)) return false;
  if (result.compareRange?.from !== request.compareRange?.from || result.compareRange?.through !== request.compareRange?.through || result.scope?.kind !== "rls_visible" || result.scope.storeId !== (request.storeId ?? null)) return false;
  if (typeof result.unit !== "string" || typeof result.aggregation !== "string" || !result.quality || !["live_verified", "simulation", "partial", "blocked"].includes(result.quality.status) || !Array.isArray(result.quality.codes) || !result.quality.codes.every(code => typeof code === "string" && /^[A-Z0-9_]{1,100}$/.test(code))) return false;
  if (typeof result.quality.futureDataset !== "boolean" || result.quality.status === "simulation" && request.mode !== "simulation") return false;
  if (result.quality.status === "live_verified" && (request.mode !== "live" || result.quality.futureDataset || result.status !== "success" || result.read?.complete !== true)) return false;
  if (!Array.isArray(result.rows) || result.rows.length > 20 || !result.rows.every(row => row && typeof row.id === "string" && typeof row.name === "string" && typeof row.unit === "string" && (row.quantity === null || typeof row.quantity === "number" && Number.isFinite(row.quantity) && row.quantity >= 0 && row.quantity <= Number.MAX_SAFE_INTEGER) && (!row.details || Array.isArray(row.details) && row.details.every(line => typeof line === "string")))) return false;
  if (!["success", "partial"].includes(result.status) && (result.rows.length || result.comparison !== null)) return false;
  const comparison = result.comparison;
  if (comparison && (![comparison.firstTotal, comparison.secondTotal].every(number => typeof number === "number" && Number.isFinite(number) && number >= 0) || !Number.isFinite(comparison.change) || comparison.percentageChange !== null && !Number.isFinite(comparison.percentageChange))) return false;
  return result.read && Number.isSafeInteger(result.read.rows) && result.read.rows >= 0 && typeof result.read.complete === "boolean" && ["none", "single_bounded_query", "verified_keyset"].includes(result.read.method);
}
export async function fetchLiveAssistantReply(request: LiveAssistantRequest, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<AssistantClientResult> {
  try {
    const response = await fetcher("/api/sophie-ai/assistant/", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request), signal });
    if (response.status === 401) return { status: "error", code: "AUTHENTICATION_REQUIRED" };
    if (response.status === 403) return { status: "error", code: "PERMISSION_DENIED" };
    if (!response.ok && response.status !== 400) return { status: "error", code: "API_UNAVAILABLE" };
    const payload: unknown = await response.json();
    return isMatchingAssistantReply(payload, request) ? { status: "ready", reply: payload } : { status: "error", code: "INVALID_RESPONSE" };
  } catch { return { status: "error", code: signal.aborted ? "CANCELLED" : "API_UNAVAILABLE" }; }
}
