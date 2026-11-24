import type { ForecastSourceType, ForecastV4Run } from "./forecastV4Contract";
import { validateForecastInventoryAsOf } from "./forecastV4Contract";
import { validateForecastSkuMenuId } from "./forecastV4Adapter";
import type { ForecastV4ModelInput } from "./forecastV4Model";

export type Row = Record<string, unknown>;
export type DataMode = "live" | "demo" | "historical_simulation";
export type DataScope = { asOfDate: string; today: string; mode: DataMode };
export const businessTimezone = "Asia/Bangkok";
export function numeric(value: unknown): number | null {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return null;
  if (typeof value !== "number" && typeof value !== "string") throw new Error("Invalid numeric type");
  if (typeof value === "string" && !/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value.trim())) throw new Error("Invalid number");
  const result = typeof value === "number" ? value : Number(value.replaceAll(",", ""));
  if (!Number.isFinite(result) || Math.abs(result) > Number.MAX_SAFE_INTEGER) throw new Error("Invalid finite/safe number");
  return result;
}
export function requiredNumber(value: unknown, field: string): number {
  const result = numeric(value);
  if (result === null || result < 0) throw new Error(`Missing/invalid nonnegative number: ${field}`);
  return result;
}
export function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Missing text");
  return value.trim();
}
/** Count-unit spelling aliases only. No quantity, pack or physical conversion. */
export function normalizeUnit(value: unknown): string {
  const unit = text(value);
  return ["piece", "pcs.", "pcs"].includes(unit.toLowerCase()) ? "pcs" : unit;
}
export function dateOnly(value: unknown): string {
  if (value instanceof Date) {
    if (!Number.isFinite(value.valueOf())) throw new Error("Invalid date");
    return new Intl.DateTimeFormat("en-CA", { timeZone: businessTimezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
  }
  const input = text(value);
  const day = input.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) throw new Error("Invalid calendar date");
  if (input.length === 10) return day;
  // PostgreSQL timestamps without offset are interpreted in the business timezone.
  if (!/^\d{4}-\d{2}-\d{2}[T ](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-4])(?::?[0-5]\d)?)?$/.test(input)) throw new Error("Invalid timestamp");
  let timestamp = input.replace(" ", "T");
  if (!/(Z|[+-]\d{2}(?::?\d{2})?)$/.test(timestamp)) timestamp += "+07:00";
  else timestamp = timestamp.replace(/([+-]\d{2})$/, "$1:00");
  return dateOnly(new Date(timestamp));
}
export function addDays(day: string, amount: number) { return new Date(Date.parse(dateOnly(day)) + amount * 86400000).toISOString().slice(0, 10); }
export function validateScope(scope: DataScope) {
  if (dateOnly(scope.asOfDate) !== scope.asOfDate || dateOnly(scope.today) !== scope.today) throw new Error("Scope requires date-only values");
  if (!["live", "demo", "historical_simulation"].includes(scope.mode)) throw new Error("Invalid mode");
  if (scope.mode === "live" && scope.asOfDate > scope.today) throw new Error("Future as-of requires demo/simulation mode");
}

// Only names supplied by the user or observed in the project Dashboard are defaults.
// No punctuation/case folding: ambiguous aliases must not silently select another field.
export const knownMappings = {
  POS: { soldAt: "Order_DateTime", menuSkuId: "Menu_SKU_ID", quantity: "Quantity", promotionId: "Promotion_ID" },
  Menu: { menuSkuId: "SKU_ID", name: "SKU_Name" },
  BOM: { menuSkuId: "Menu_SKU_ID", ingredientSkuId: "Ingredient_SKU_ID", quantity: "Quantity", unit: "UOM", unitCost: "Unit_Cost ($)", extendedCost: "Extended_Cost ($)" },
  SKU: { date: "Date", ingredientSkuId: "SKU_ID", closingStock: "Closing_Stock", baseUnit: "Base_Unit" },
  SKU_Master: { ingredientSkuId: "SKU_ID", name: "SKU_Name", baseUnit: "Base_Unit", leadDays: "Lead_Time_Days", safetyDays: "Safety_Days_Assumed", minimumPurchaseUnits: "Min_Order_Purchase_Units" },
  Purchase_Orders: { batchId: "Batch_ID", ingredientSkuId: "SKU_ID", orderDate: "Order_Date", receiptDate: "Receipt_Date", quantityBase: "Qty_Base", status: "Status" },
  Weekly_Summary: { weekStart: "Week_Start", netUsd: "Net_USD" },
} as const;
export type TableName = keyof typeof knownMappings | "Promotion" | "Festival_Calendar";
export function mapColumns(row: Row, mapping: Readonly<Record<string, string>>, verifiedColumns: readonly string[]): Row {
  return Object.fromEntries(Object.entries(mapping).map(([target, column]) => {
    if (!verifiedColumns.includes(column) || !Object.hasOwn(row, column)) throw new Error(`Unverified/missing column: ${column}`);
    return [target, row[column]];
  }));
}
export type MenuRecord = { menuSkuId: string; name: string };
export function menuRecord(row: Row): MenuRecord { const menuSkuId = text(row.menuSkuId); validateForecastSkuMenuId(menuSkuId); return { menuSkuId, name: text(row.name) }; }
export type SaleRecord = { date: string; menuSkuId: string; quantity: number; promotionId: string | null };
export function saleRecord(row: Row): SaleRecord { const menuSkuId = text(row.menuSkuId); validateForecastSkuMenuId(menuSkuId); return { date: dateOnly(row.soldAt), menuSkuId, quantity: requiredNumber(row.quantity, "quantity"), promotionId: row.promotionId == null || row.promotionId === "" ? null : text(row.promotionId) }; }
export type BomRecord = { menuSkuId: string; ingredientSkuId: string; quantity: number; unit: string; unitCost: number | null; extendedCost: number | null };
export function bomRecord(row: Row): BomRecord {
  const menuSkuId = text(row.menuSkuId); validateForecastSkuMenuId(menuSkuId);
  const quantity = requiredNumber(row.quantity, "BOM quantity"); if (!quantity) throw new Error("BOM quantity must be positive");
  return { menuSkuId, ingredientSkuId: text(row.ingredientSkuId), quantity, unit: normalizeUnit(row.unit), unitCost: row.unitCost == null ? null : requiredNumber(row.unitCost, "unitCost"), extendedCost: row.extendedCost == null ? null : requiredNumber(row.extendedCost, "extendedCost") };
}
export type InventoryRecord = { date: string; ingredientSkuId: string; closingStock: number; baseUnit: string };
export function inventoryRecord(row: Row): InventoryRecord { return { date: dateOnly(row.date), ingredientSkuId: text(row.ingredientSkuId), closingStock: requiredNumber(row.closingStock, "closingStock"), baseUnit: normalizeUnit(row.baseUnit) }; }
export type Snapshot = { asOfDate: string; status: "ready" | "missing" | "stale"; items: InventoryRecord[]; missingSkuIds: string[] };
export function inventorySnapshot(rows: InventoryRecord[], scope: DataScope, expectedSkuIds: readonly string[]): Snapshot {
  validateScope(scope);
  if (!expectedSkuIds.length || new Set(expectedSkuIds).size !== expectedSkuIds.length) throw new Error("Expected unique inventory SKU catalog required");
  const seen = new Set<string>();
  for (const row of rows) {
    dateOnly(row.date); requiredNumber(row.closingStock, "closingStock"); text(row.baseUnit);
    if (row.date > scope.asOfDate) throw new Error("Future inventory leakage");
    const key = `${row.date}:${row.ingredientSkuId}`;
    if (seen.has(key)) throw new Error("Duplicate SKU/day: batch structure must be verified; stock was not summed");
    seen.add(key);
  }
  const items = rows.filter(row => row.date === scope.asOfDate).map(row => ({ ...row, baseUnit: normalizeUnit(row.baseUnit) }));
  const missingSkuIds = expectedSkuIds.filter(id => !items.some(row => row.ingredientSkuId === id));
  return { asOfDate: scope.asOfDate, items, missingSkuIds, status: !missingSkuIds.length ? "ready" : rows.some(row => row.date < scope.asOfDate) ? "stale" : "missing" };
}
export type SkuMasterRecord = { ingredientSkuId: string; name: string; baseUnit: string; leadDays: number; safetyDays: number; minimumPurchaseUnits: number };
export function skuMasterRecord(row: Row): SkuMasterRecord { return { ingredientSkuId: text(row.ingredientSkuId), name: text(row.name), baseUnit: normalizeUnit(row.baseUnit), leadDays: requiredNumber(row.leadDays, "leadDays"), safetyDays: requiredNumber(row.safetyDays, "safetyDays"), minimumPurchaseUnits: requiredNumber(row.minimumPurchaseUnits, "MOQ") }; }
export function purchaseOrderRecord(row: Row) { return { batchId: text(row.batchId), ingredientSkuId: text(row.ingredientSkuId), orderDate: dateOnly(row.orderDate), receiptDate: row.receiptDate == null || row.receiptDate === "" ? null : dateOnly(row.receiptDate), quantityBase: requiredNumber(row.quantityBase, "PO quantity"), status: row.status == null ? null : text(row.status) }; }
export function weeklySummaryRecord(row: Row) { return { weekStart: dateOnly(row.weekStart), netUsd: numeric(row.netUsd) }; }
// Promotion/Festival column names are not yet verified. Bind these semantic fields
// to exact names through a verified schema instead of inventing database columns.
export type CalendarEvent = { id: string; startDate: string; endDate: string; knownOn: string; menuSkuId: string | null };
export function calendarEvent(row: Row): CalendarEvent {
  const startDate = dateOnly(row.startDate), endDate = dateOnly(row.endDate), knownOn = dateOnly(row.knownOn);
  if (endDate < startDate) throw new Error("Invalid event range");
  return { id: text(row.id), startDate, endDate, knownOn, menuSkuId: row.menuSkuId == null ? null : text(row.menuSkuId) };
}
export function weeklySales(sales: SaleRecord[], menus: MenuRecord[], scope: DataScope) {
  validateScope(scope);
  const catalog = new Set(menus.map(row => row.menuSkuId));
  if (!catalog.size || catalog.size !== menus.length) throw new Error("Missing/duplicate menu catalog");
  const grouped = new Map<string, { week_start: string; sku_id: string; target_qty: number }>();
  for (const row of sales) {
    if (dateOnly(row.date) > scope.asOfDate) throw new Error("Future sales leakage");
    if (!catalog.has(row.menuSkuId)) throw new Error("Unknown menu SKU mapping");
    const week = addDays(row.date, -((new Date(row.date).getUTCDay() + 6) % 7));
    if (addDays(week, 6) > scope.asOfDate) continue; // Never label a partial week as a full target.
    const key = `${week}:${row.menuSkuId}`;
    const previous = grouped.get(key)?.target_qty ?? 0;
    grouped.set(key, { week_start: week, sku_id: row.menuSkuId, target_qty: requiredNumber(previous + requiredNumber(row.quantity, "quantity"), "weekly quantity") });
  }
  // Missing weeks remain absent, never imputed as zero. Coverage is a separate gate.
  return [...grouped.values()].sort((a, b) => a.week_start.localeCompare(b.week_start) || a.sku_id.localeCompare(b.sku_id));
}
export function contextFeatures(events: CalendarEvent[], weekStart: string, scope: DataScope) {
  validateScope(scope); const end = addDays(weekStart, 6);
  return events.filter(event => event.knownOn <= scope.asOfDate && event.startDate <= end && event.endDate >= weekStart);
}
export function prepareV4History(sales: SaleRecord[], menus: MenuRecord[], scope: DataScope): Pick<ForecastV4ModelInput, "dataAsOfDate" | "historyWeekly"> & { dataSource: "supabase"; mode: DataMode; sourceType: ForecastSourceType } {
  validateScope(scope);
  if (new Date(scope.asOfDate).getUTCDay() !== 0) throw new Error("V4 as-of must be Sunday; choose the last complete week explicitly");
  return { dataAsOfDate: scope.asOfDate, historyWeekly: weeklySales(sales, menus, scope), dataSource: "supabase", mode: scope.mode, sourceType: scope.mode === "live" ? "model" : "demo" };
}
export function validateRunScope(run: ForecastV4Run, scope: DataScope) {
  validateScope(scope);
  validateForecastInventoryAsOf(run, { asOfDate: scope.asOfDate, sourceType: scope.mode === "live" ? "model" : "demo" });
}
export function prepareAdvice(bom: BomRecord[], masters: SkuMasterRecord[], snapshot: Snapshot) {
  if (snapshot.status !== "ready") throw new Error("Missing/Stale inventory data");
  if (new Set(masters.map(row => row.ingredientSkuId)).size !== masters.length) throw new Error("Duplicate SKU master");
  return bom.map(line => {
    const master = masters.find(row => row.ingredientSkuId === line.ingredientSkuId);
    const stocks = snapshot.items.filter(row => row.ingredientSkuId === line.ingredientSkuId);
    if (!master || stocks.length !== 1) throw new Error("Missing/duplicate ingredient stock/master");
    const stock = stocks[0];
    if (stock.date !== snapshot.asOfDate || line.unit !== master.baseUnit || stock.baseUnit !== master.baseUnit) throw new Error("Unit mismatch or snapshot date mismatch");
    return { menuSkuId: line.menuSkuId, ingredientSkuId: master.ingredientSkuId, ingredientName: master.name, baseUnit: master.baseUnit, bomQuantity: line.quantity, availableStock: stock.closingStock, leadDays: master.leadDays, safetyDays: master.safetyDays, minimumPurchaseUnits: master.minimumPurchaseUnits, pendingPurchaseOrderQuantity: null, pendingPurchaseOrderStatus: "unknown" as const, asOfDate: snapshot.asOfDate };
  });
}
