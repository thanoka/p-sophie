export interface PurchasePlanInput {
  skuId: string; unit: string; snapshotDate: string; decisionDate: string;
  closingStock: number; unusableStock: number; nominalDemand: number;
  demandDays: number; leadDays: number; reviewDays: number;
  lossIncludedInDemand: boolean; handlingLossPercent: number | null;
  safetyStock: number; pendingQuantity: number | null; pendingAvailableBy: string | null;
  packSize: number; minimumPacks: number; maximumStock: number | null;
  managerConfirmed: boolean;
}
export type PurchasePlan = { status: "blocked"; errors: string[] } | {
  status: "review"; errors: []; start: string; end: string; grossDemand: number;
  usableStock: number; targetStock: number; netRequirement: number;
  purchasePacks: number; purchaseQuantity: number; warnings: string[];
};
const valid = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;
export function validPlanDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
}
export function planDay(date: string, delta: number) {
  if (!validPlanDate(date) || !Number.isInteger(delta)) throw Error("Invalid date");
  return new Date(Date.parse(`${date}T00:00:00Z`) + delta * 86400000).toISOString().slice(0, 10);
}
export function bangkokDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  return ["year", "month", "day"].map(type => parts.find(p => p.type === type)!.value).join("-");
}

/** A manager-entered plan in the ingredient's stock unit. Never a Live model prediction or a PO write. */
export function planPurchase(input: PurchasePlanInput): PurchasePlan {
  const errors: string[] = [];
  if (!input.skuId.trim() || !input.unit.trim()) errors.push("Choose an ingredient and its stock unit.");
  const datesValid = validPlanDate(input.snapshotDate) && validPlanDate(input.decisionDate);
  if (!datesValid) errors.push("Valid snapshot and decision dates are required.");
  else if (input.snapshotDate !== planDay(input.decisionDate, -1)) errors.push("Use the manager-confirmed closing stock from the night immediately before the decision date.");
  const quantities = [input.closingStock, input.unusableStock, input.nominalDemand, input.safetyStock];
  if (!quantities.every(valid)) errors.push("Stock, unavailable stock, demand and safety stock must be explicit nonnegative quantities.");
  else if (input.unusableStock > input.closingStock) errors.push("Unavailable stock cannot exceed closing stock.");
  if (![input.leadDays, input.reviewDays, input.demandDays].every(n => valid(n) && Number.isInteger(n)) || input.reviewDays < 1 || input.leadDays + input.reviewDays > 365 || input.demandDays !== input.leadDays + input.reviewDays) errors.push("Demand must cover exactly lead time plus review period (1–365 days).");
  if (!input.lossIncludedInDemand && (!valid(input.handlingLossPercent) || input.handlingLossPercent >= 100)) errors.push("Enter a confirmed handling loss from 0 to less than 100%, or confirm demand already includes loss.");
  if (input.pendingQuantity === null || !valid(input.pendingQuantity)) errors.push("Confirm outstanding PO quantity, including an explicit zero when none is outstanding.");
  if (!valid(input.packSize) || input.packSize <= 0 || !valid(input.minimumPacks) || !Number.isInteger(input.minimumPacks)) errors.push("Enter a positive pack size and a nonnegative whole-number MOQ in packs.");
  if (input.maximumStock !== null && !valid(input.maximumStock)) errors.push("The storage/freshness limit must be nonnegative or left unset.");
  if (!input.managerConfirmed) errors.push("Manager review of stock, demand period, loss, PO balance and purchase units is required.");
  if (errors.length) return { status: "blocked", errors };
  const start = input.decisionDate, end = planDay(start, input.demandDays - 1);
  if (input.pendingQuantity! > 0 && (!input.pendingAvailableBy || !validPlanDate(input.pendingAvailableBy) || input.pendingAvailableBy < start || input.pendingAvailableBy > end)) return { status: "blocked", errors: ["Outstanding receipts must have a confirmed arrival date within this planning period; reconcile already-received or later orders separately."] };
  const grossDemand = input.lossIncludedInDemand ? input.nominalDemand : input.nominalDemand / (1 - input.handlingLossPercent! / 100);
  const usableStock = input.closingStock - input.unusableStock;
  const targetStock = grossDemand + input.safetyStock;
  const netRequirement = Math.max(0, targetStock - usableStock - input.pendingQuantity!);
  // Tolerate representational error only at an integer pack boundary.
  const packs = netRequirement / input.packSize;
  const nearest = Math.round(packs);
  const rounded = nearest > 0 && Math.abs(packs - nearest) <= Number.EPSILON * Math.max(1, Math.abs(packs)) * 4 ? nearest : Math.ceil(packs);
  const purchasePacks = netRequirement === 0 ? 0 : Math.max(input.minimumPacks, rounded);
  const purchaseQuantity = purchasePacks * input.packSize;
  if (![grossDemand, targetStock, netRequirement, purchasePacks, purchaseQuantity].every(valid) || !Number.isSafeInteger(purchasePacks)) return { status: "blocked", errors: ["The calculated quantity is outside the supported range."] };
  if (input.maximumStock !== null && usableStock + input.pendingQuantity! + purchaseQuantity > input.maximumStock) return { status: "blocked", errors: ["The rounded order exceeds the manager's storage/freshness limit. Review delivery splits, pack size or MOQ."] };
  return { status: "review", errors: [], start, end, grossDemand, usableStock, targetStock, netRequirement, purchasePacks, purchaseQuantity, warnings: [
    "Manager-entered demand; not a Live LightGBM prediction. Weekly forecasts are not divided into daily demand.",
    "Daily demand and receipt timing are not simulated. Check stock availability before each delivery and use urgent supply if needed.",
    ...(input.maximumStock === null ? ["No storage/freshness limit entered. Check expiry and capacity before placing an order."] : []),
    "A reviewable recommendation only. No purchase order has been created or sent.",
  ] };
}

export function purchasePlanCsv(rows: readonly { input: PurchasePlanInput; name: string }[]) {
  const cell = (value: unknown) => { let s = String(value ?? ""); if (/^[\s]*[=+@-]/.test(s) || /^[\t\r\n]/.test(s)) s = "'" + s; return '"' + s.replaceAll('"', '""') + '"'; };
  const headers = ["Source", "SKU", "Ingredient", "Unit", "Closing date", "Plan start", "Plan end", "Closing stock", "Unavailable stock", "Nominal demand", "Demand days", "Lead days", "Review days", "Loss already included", "Loss percent", "Gross demand", "Safety stock", "Outstanding PO", "PO available by", "Pack size", "MOQ packs", "Stock limit", "Purchase packs", "Purchase quantity", "Status", "Limitations"];
  return "\uFEFF" + [headers, ...rows.map(({ input: i, name }) => {
    const p = planPurchase(i); if (p.status !== "review") throw Error("Only valid reviewed plans can be exported");
    return ["Supabase closing stock + manager-entered plan", i.skuId, name, i.unit, i.snapshotDate, p.start, p.end, i.closingStock, i.unusableStock, i.nominalDemand, i.demandDays, i.leadDays, i.reviewDays, i.lossIncludedInDemand, i.lossIncludedInDemand ? "Included in demand" : i.handlingLossPercent, p.grossDemand, i.safetyStock, i.pendingQuantity, i.pendingAvailableBy, i.packSize, i.minimumPacks, i.maximumStock, p.purchasePacks, p.purchaseQuantity, "Manager review; not an order", p.warnings.join(" | ")];
  })].map(row => row.map(cell).join(",")).join("\r\n");
}
