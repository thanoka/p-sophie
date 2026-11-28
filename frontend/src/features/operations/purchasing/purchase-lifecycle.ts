import type { SuggestAdviceResult } from "../../sophie-ai-experiment/suggestAdviceContract";
import type { HistoryMode } from "../../sophie-ai-experiment/adviceHistoryRepository";
import { adaptAdviceForMessenger } from "../../sophie-ai-experiment/adviceMessengerAdapter";
import { validPlanDate } from "./replenishment";

/** Internal contracts only. Never accept client-supplied roles or confirmed events as authorization. */
export const purchaseWriteBlockers = [
  "No verified atomic database operation with a unique advice/run/scope idempotency key.",
  "No verified actual-receipt and cancellation quantity ledger or manager-write permission.",
  "No verified transactional advice-to-PO link and fresh stock/demand/open-PO revalidation.",
] as const;
export interface PurchaseCandidate {
  adviceId: string; forecastRunId: string; snapshotId: string; asOfDate: string;
  mode: HistoryMode; ingredientSkuId: string; unit: string; quantityBase: number;
  idempotencyKey: string;
}
export function purchaseCandidate(result: SuggestAdviceResult, skuId: string, mode: HistoryMode): PurchaseCandidate {
  const item = result.ingredients.find(i => i.ingredientSkuId === skuId);
  // The current model contract cannot establish a leakage-safe Live run.
  if (mode === "live" || result.sourceType !== "demo" || result.dataSource !== "fixture") throw Error("Live purchase preparation is not verified");
  if (!result.analysisId || !result.forecastRunId || !result.inventorySnapshotId || !validPlanDate(result.asOfDate) ||
      result.status !== "calculated" || !result.completeDemand || result.warnings.some(w => w.severity === "blocking") ||
      !item || item.demand.status !== "exact" || item.pendingPurchaseOrder.status !== "known" ||
      item.reorder.status !== "calculated" || item.reorder.blockers.length || !item.baseUnit ||
      !Number.isFinite(item.reorder.quantityBase) || item.reorder.quantityBase! <= 0) throw Error("Advice is not ready for purchase review");
  const card = adaptAdviceForMessenger(result, "en").cards.find(c => c.kind === "reorder" && c.ingredientSkuId === skuId);
  if (!card || card.certainty !== "exact") throw Error("Verified reorder card required");
  const adviceId = card.adviceId;
  return { adviceId, forecastRunId: result.forecastRunId, snapshotId: result.inventorySnapshotId,
    asOfDate: result.asOfDate, mode, ingredientSkuId: skuId, unit: item.baseUnit,
    quantityBase: item.reorder.quantityBase!,
    // Stable across retries and repeated analyses of the same run/snapshot/ingredient.
    // The future server must derive this identity and enforce a database unique constraint atomically.
    idempotencyKey: JSON.stringify([mode, result.forecastRunId, result.inventorySnapshotId, skuId, "reorder"]) };
}
export interface ConfirmedPurchase {
  schemaVersion: 1; poId: string; candidate: PurchaseCandidate; ordered: number;
  events: ConfirmedQuantityEvent[];
}
export interface ConfirmedQuantityEvent {
  eventId: string; kind: "receipt" | "cancellation"; quantity: number;
  occurredAt: string; actorId: string; reason: string | null;
}
function positive(n: number) { return Number.isFinite(n) && n > 0 && n <= Number.MAX_SAFE_INTEGER; }
function timestamp(s: string) {
  return /T.*(?:Z|[+-]\d\d:\d\d)$/.test(s) && Number.isFinite(Date.parse(s));
}
/** Replay only server-confirmed records. A Received status or planned Receipt_Date is NOT an event. */
export function purchaseBalance(order: ConfirmedPurchase) {
  if (order.schemaVersion !== 1 || !order.poId || !positive(order.ordered) || order.ordered !== order.candidate.quantityBase) throw Error("Invalid confirmed purchase");
  const ids = new Set<string>();
  let received = 0, cancelled = 0;
  for (const e of order.events) {
    if (!e.eventId || ids.has(e.eventId) || !e.actorId || !timestamp(e.occurredAt) || !positive(e.quantity) ||
        !["receipt", "cancellation"].includes(e.kind)) throw Error("Invalid confirmed quantity event");
    ids.add(e.eventId);
    if (e.kind === "receipt") received += e.quantity; else cancelled += e.quantity;
    if (received + cancelled > order.ordered) throw Error("Receipt/cancellation exceeds outstanding quantity");
  }
  const open = order.ordered - received - cancelled;
  return { ordered: order.ordered, received, cancelled, open,
    status: open === 0 ? (cancelled > 0 ? "cancelled" : "received") : received > 0 ? "partially_received" : "ordered",
    adviceStatus: cancelled > 0 ? "refresh_required" : "ordered",
    refreshRequired: cancelled > 0 } as const;
}
export function appendConfirmedEvent(order: ConfirmedPurchase, event: ConfirmedQuantityEvent,
  context: { verifiedManagerId: string | null; now: string }): ConfirmedPurchase {
  if (!context.verifiedManagerId || event.actorId !== context.verifiedManagerId) throw Error("Authorized manager confirmation required");
  if (!timestamp(context.now) || !timestamp(event.occurredAt) || Date.parse(event.occurredAt) > Date.parse(context.now)) throw Error("Future or invalid confirmation");
  purchaseBalance(order);
  const prior = order.events.find(e => e.eventId === event.eventId);
  if (prior) {
    if (JSON.stringify(prior) !== JSON.stringify(event)) throw Error("Idempotency conflict");
    return order;
  }
  const next = { ...order, events: [...order.events, { ...event }] };
  purchaseBalance(next);
  return next;
}
/** No production write adapter exists. All commands are rejected, including repeated clicks. */
export function purchaseWriteResponse(authenticated: boolean) {
  return { status: authenticated ? 409 : 401,
    body: { error: authenticated ? "PURCHASE_WRITES_NOT_VERIFIED" : "AUTHENTICATION_REQUIRED",
      create: false, receive: false, cancel: false, blockers: authenticated ? [...purchaseWriteBlockers] : [] } };
}

/** Pure replay helper, to be called inside a future database transaction, not an atomic repository. */
export function linkConfirmedOrder(existing: readonly ConfirmedPurchase[], confirmed: ConfirmedPurchase) {
  purchaseBalance(confirmed);
  if (confirmed.candidate.mode === "live") throw Error("Live purchase linking is not verified");
  const prior = existing.find(p => p.candidate.idempotencyKey === confirmed.candidate.idempotencyKey);
  if (prior) {
    if (prior.poId !== confirmed.poId || prior.ordered !== confirmed.ordered ||
        prior.candidate.unit !== confirmed.candidate.unit) throw Error("Duplicate advice purchase conflict");
    return [...existing];
  }
  if (existing.some(p => p.poId === confirmed.poId)) throw Error("PO already linked");
  return [...existing, structuredClone(confirmed)];
}

/** Auth status comes only from the request-scoped server getUser verification. */
export async function blockedPurchaseLifecycleResponse(verify: () => Promise<"authenticated" | "unauthenticated" | "error">) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const status = await verify();
    if (status === "error") return Response.json({ error: "AUTH_SERVICE_UNAVAILABLE" }, { status: 503, headers });
    const result = purchaseWriteResponse(status === "authenticated");
    return Response.json(result.body, { status: result.status, headers });
  } catch { return Response.json({ error: "AUTH_SERVICE_UNAVAILABLE" }, { status: 503, headers }); }
}

/** Recompute through the existing engine after cancellation; callers must reload all inputs.
 * This is preparation only: no stock/PO mutation and no automatic new order. */
export async function refreshCancelledPurchaseAdvice(
  order: ConfirmedPurchase,
  loadCurrent: () => Promise<import("../../sophie-ai-experiment/suggestAdviceContract").SuggestAdviceInput>,
) {
  if (!purchaseBalance(order).refreshRequired) throw Error("Cancellation refresh is not required");
  const input = await loadCurrent();
  if (input.analysisId === "" || input.inventory.snapshotId === order.candidate.snapshotId ||
      input.forecast.run.dataAsOfDate < order.candidate.asOfDate) throw Error("Fresh stock and analysis identity required");
  const { analyzeForecastV4 } = await import("../../sophie-ai-experiment/suggestAdviceEngine");
  const result = analyzeForecastV4(input);
  if (!result.completeDemand || result.status !== "calculated" ||
      result.ingredients.some(i => i.pendingPurchaseOrder.status !== "known")) throw Error("Current stock, demand and open PO balances are not ready");
  if ((order.candidate.mode === "live") || result.sourceType !== "demo" || result.dataSource !== "fixture") throw Error("Live refresh repository is not verified");
  return result;
}
