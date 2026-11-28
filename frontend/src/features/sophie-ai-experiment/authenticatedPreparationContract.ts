import type { ForecastV4ModelInput } from "./forecastV4Model";
import type { SchemaEvidence } from "./supabaseSchemaValidation";
import type { VerifiedSchema } from "./supabaseForecastRepository";
import type { TableName } from "./supabaseDataAdapter";

export type PreparationRequest = { mode: "live" | "simulation"; asOfDate: string; historyStart: string; simulationId?: string };
/** Trusted server configuration, supplied only after an authorized schema/business audit. */
export interface PreparationEvidence {
  schema: VerifiedSchema;
  keys: SchemaEvidence;
  columnTypes: Partial<Record<TableName, Record<string, string>>>;
  reference: string;
  datasetClassification: "live" | "simulation";
  /** All reads must refer to one owner-confirmed immutable dataset revision.
   * Separate Data API calls are not a database transaction/snapshot. */
  snapshot: { id: string; immutable: true; reference: string };
  coverage: { from: string; through: string; complete: boolean; reference: string };
  pos: {
    statusField: string;
    completedStatuses: readonly string[];
    cancelledStatuses: readonly string[];
    refundStatuses: readonly string[];
    /** Semantic mapped fields, not a guessed Order_DateTime/Menu_SKU_ID tuple. */
    lineIdentityFields: readonly string[];
    completedQuantityMeaning: "net-nonnegative";
    reference: string;
  };
  conversions?: readonly { fromUnit: string; toUnit: string; factor: number; knownOn: string; reference: string }[];
  packs?: Readonly<Record<string, { purchaseUnit: string; baseUnit: string; baseUnitsPerPurchaseUnit: number; knownOn: string; reference: string }>>;
  /** Presence of BOM rows alone does not prove a complete recipe. */
  bomCompleteness?: { menuSkuIds: readonly string[]; knownOn: string; reference: string };
  pendingPO?: {
    statusField: string;
    pendingQuantityField: string;
    /** Timestamp at which status, remaining quantity and any expected receipt became known. */
    knownOnField: string;
    /** Verified semantic fields identifying a unique outstanding PO line, not a guessed batch/SKU pair. */
    lineIdentityFields?: readonly string[];
    /** Owner-confirmed expected availability; Receipt_Date is never repurposed automatically. */
    expectedAvailabilityField?: string;
    quantityMeaning: "remaining-in-sku-master-base-unit";
    statusMeaning: Readonly<Record<string, "pending" | "closed" | "cancelled">>;
    completeAsOf: string;
    reference: string;
  };
}
export type QualityIssue = { code: string; severity: "blocker" | "warning"; table?: TableName; count?: number };
export type WeeklyInputDraft = Pick<ForecastV4ModelInput, "dataAsOfDate" | "historyWeekly">;

