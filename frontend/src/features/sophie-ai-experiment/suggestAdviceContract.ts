import type { ForecastSourceType, ForecastV4Run } from "./forecastV4Contract";
import type { BomRecord, MenuRecord, SkuMasterRecord, Snapshot } from "./supabaseDataAdapter";

export type CalculationStatus = "exact" | "lower_bound" | "unavailable";
export type QualityCode = "AS_OF_MISMATCH" | "SOURCE_MISMATCH" | "INVENTORY_NOT_READY" | "MISSING_BOM" | "INCOMPLETE_FORECAST" | "UNIT_MISMATCH" | "MISSING_STOCK" | "MISSING_MASTER" | "UNKNOWN_PO" | "PO_TIMING" | "INVALID_POLICY" | "MISSING_PACK_SIZE" | "INSUFFICIENT_HORIZON" | "SNAPSHOT_LIMITATION";
export interface DataQualityWarning {
  code: QualityCode;
  severity: "warning" | "blocking";
  message: string;
  ingredientSkuId: string | null;
  menuSkuId: string | null;
}
export type PendingPurchaseOrder =
  | { status: "unknown"; quantityBase: null }
  | { status: "known"; quantityBase: number; availableBy: string | null };
export interface IngredientDemand {
  quantity: number | null;
  status: CalculationStatus;
  contributions: { menuSkuId: string; forecastQuantity: number; bomQuantity: number; ingredientQuantity: number; unit: string }[];
}
export interface Shortage { quantity: number | null; status: CalculationStatus; basis: "on_hand_only" }
export interface Surplus { quantity: number | null; status: CalculationStatus; basis: "on_hand_minus_full_horizon_demand" }
export interface ReorderRecommendation {
  status: "calculated" | "needs_data";
  quantityBase: number | null;
  purchaseUnits: number | null;
  packSizeBase: number | null;
  minimumPurchaseUnits: number | null;
  leadDays: number | null;
  safetyDays: number | null;
  netShortage: number | null;
  blockers: QualityCode[];
  basis: "full_forecast_horizon_top_up";
  timingStatus: "not_assessed_weekly_forecast";
}
export interface IngredientAdvice {
  ingredientSkuId: string;
  ingredientName: string | null;
  baseUnit: string | null;
  availableStock: number | null;
  demand: IngredientDemand;
  shortage: Shortage;
  surplus: Surplus;
  pendingPurchaseOrder: PendingPurchaseOrder;
  reorder: ReorderRecommendation;
}
export interface SuggestAdviceInput {
  forecast: ForecastV4Run;
  /** Complete intended forecast scope, not the current chart selection. */
  menus: readonly MenuRecord[];
  bom: readonly BomRecord[];
  /** Explicit recipe audit: presence of some lines alone cannot establish completeness. */
  completeBomMenuSkuIds: readonly string[];
  masters: readonly SkuMasterRecord[];
  inventory: Snapshot & { sourceType: ForecastSourceType; snapshotId: string };
  /** Base units per purchase unit; do not assume MOQ is in kg/g. */
  packSizesBase: Readonly<Record<string, number | null>>;
  pendingPurchaseOrders: Readonly<Record<string, PendingPurchaseOrder>>;
  dataSource: "supabase" | "fixture";
  analysisId: string;
  generatedAt: string;
}
/** JSON-safe, versioned envelope for future Messenger cards and History snapshots. */
export interface SuggestAdviceResult {
  schemaVersion: "1.0.0";
  analysisId: string;
  generatedAt: string;
  algorithmVersion: "v4-bom-horizon-1";
  forecastRunId: string;
  modelVersion: string;
  forecastStatus: ForecastV4Run["run"]["status"];
  sourceType: ForecastSourceType;
  dataSource: SuggestAdviceInput["dataSource"];
  inventorySnapshotId: string;
  asOfDate: string;
  periodStart: string;
  periodEnd: string;
  menuScope: string[];
  status: "calculated" | "partial" | "blocked";
  completeDemand: boolean;
  ingredients: IngredientAdvice[];
  warnings: DataQualityWarning[];
  assumptions: string[];
}
