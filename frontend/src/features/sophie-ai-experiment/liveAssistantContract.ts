import type { PreparationEvidence } from "./authenticatedPreparationContract";
import type { ReadClient } from "./supabaseForecastRepository";
import type { AuthPort } from "../../lib/auth";
import type { SophieIntent } from "./sophieMessengerController";

export type LiveAssistantIntent = SophieIntent | "sales_comparison" | "high_stock" | "unsupported";
export type LiveAssistantRequest = {
  question: string; mode: "live" | "simulation"; asOfDate: string;
  range: { from: string; through: string };
  compareRange?: { from: string; through: string };
  metric: "quantity" | "revenue"; simulationId?: string; storeId?: string;
};
export interface LiveAssistantEvidence {
  datasetClassification: "live" | "simulation" | "unknown";
  classificationReference: string;
  preparation: PreparationEvidence | null;
  thresholds?: Readonly<Record<string, { minimum?: number; unit: string; knownOn: string; reference: string }>>;
  /** Only reviewed mappings, never user-supplied column names. RLS always applies. */
  storeColumns?: Partial<Record<"SKU" | "SKU_Master" | "Menu" | "POS" | "Promotion" | "Festival_Calendar", string>>;
  revenue?: { mappedField: string; unit: string; meaning: "net-line-revenue"; reference: string };
}
export type AssistantReadClient = ReadClient & { auth: Pick<AuthPort, "getUser"> };
export type LiveAssistantStatus = "success" | "partial" | "needs_data" | "empty_dataset" | "authentication_required" | "permission_denied" | "connection_error" | "schema_mismatch" | "invalid_request" | "invalid_data" | "unsupported";
export interface LiveAssistantReply {
  schemaVersion: "1.0.0";
  intent: LiveAssistantIntent;
  status: LiveAssistantStatus;
  dataSource: "supabase";
  mode: "live" | "simulation";
  asOfDate: string;
  range: { from: string; through: string };
  compareRange: { from: string; through: string } | null;
  simulationId: string | null;
  scope: { kind: "rls_visible"; storeId: string | null };
  unit: string;
  aggregation: string;
  quality: { status: "live_verified" | "simulation" | "partial" | "blocked"; codes: string[]; futureDataset: boolean };
  rows: { id: string; name: string; quantity: number | null; unit: string; details?: string[] }[];
  comparison: { firstTotal: number; secondTotal: number; change: number; percentageChange: number | null } | null;
  read: { rows: number; complete: boolean; method: "none" | "single_bounded_query" | "verified_keyset" };
}
