import { addDays, contextFeatures, dateOnly, prepareAdvice, prepareV4History, type BomRecord, type CalendarEvent, type DataScope, type MenuRecord, type SaleRecord, type SkuMasterRecord, type Snapshot } from "./supabaseDataAdapter";
import type { ForecastV4ModelInput } from "./forecastV4Model";

/** Preparation report only. Never emits predictions, trains a model or calls an inference API. */
export function prepareSupabaseForecastData(input: {
  scope: DataScope;
  historyStart: string;
  sales: SaleRecord[];
  menus: MenuRecord[];
  bom: BomRecord[];
  skuMaster: SkuMasterRecord[];
  inventory: Snapshot;
  promotions: CalendarEvent[] | null;
  festivals: CalendarEvent[] | null;
  // Must come from an authoritative import/availability audit, not inferred from POS absence.
  coverage: { through: string; complete: boolean; posSemantics: "verified-completed-net-quantity" | "unknown" };
}) {
  const { scope } = input;
  const draft: Pick<ForecastV4ModelInput, "dataAsOfDate" | "historyWeekly"> = prepareV4History(input.sales, input.menus, scope);
  const start = dateOnly(input.historyStart);
  if (new Date(start).getUTCDay() !== 1 || start > scope.asOfDate) throw new Error("History must start on Monday before as-of");
  if (input.sales.some(row => row.date < start)) throw new Error("Sales precede declared history window");
  const blockers: string[] = [];
  if (!input.coverage.complete || dateOnly(input.coverage.through) !== scope.asOfDate) blockers.push("Historical coverage not verified through as-of");
  if (input.coverage.posSemantics === "unknown") blockers.push("POS cancellations/returns/net-quantity semantics not verified");
  if (input.inventory.asOfDate !== scope.asOfDate || input.inventory.status !== "ready") blockers.push("Missing/stale/misaligned inventory snapshot");
  const catalog = new Set(input.menus.map(menu => menu.menuSkuId));
  if (input.bom.some(line => !catalog.has(line.menuSkuId))) throw new Error("BOM references unknown menu SKU");
  for (const id of catalog) if (!input.bom.some(line => line.menuSkuId === id)) blockers.push(`Missing BOM for ${id}`);
  const keys = new Set(draft.historyWeekly.map(row => `${row.week_start}:${row.sku_id}`));
  const missingWeeks: { weekStart: string; menuSkuId: string }[] = [];
  for (let week = start; week <= addDays(scope.asOfDate, -6); week = addDays(week, 7)) {
    for (const id of catalog) if (!keys.has(`${week}:${id}`)) missingWeeks.push({ weekStart: week, menuSkuId: id });
  }
  if (missingWeeks.length) blockers.push("Missing SKU/week observations; no zero imputation");
  if (input.promotions === null) blockers.push("Promotion schema/known-on context not verified");
  if (input.festivals === null) blockers.push("Festival schema/known-on context not verified");
  const nextWeek = addDays(scope.asOfDate, 1);
  const context = {
    promotions: input.promotions === null ? null : contextFeatures(input.promotions, nextWeek, scope),
    festivals: input.festivals === null ? null : contextFeatures(input.festivals, nextWeek, scope),
  };
  // These are validated source events, NOT replacements for the Python builder's 50 model features.
  let advice: ReturnType<typeof prepareAdvice> | null = null;
  if (input.inventory.status === "ready" && input.inventory.asOfDate === scope.asOfDate) advice = prepareAdvice(input.bom, input.skuMaster, input.inventory);
  return {
    dataSource: "supabase" as const, mode: scope.mode, sourceType: scope.mode === "live" ? "model" as const : "demo" as const,
    modelInputDraft: draft, context, advice, missingWeeks,
    validation: { sourcesReady: blockers.length === 0, blockers, inferenceReady: false as const, inferenceBlocker: "Requires verified raw context tables (including promotion item/archive links), artifact metadata, and existing Python feature builder" },
  };
}
