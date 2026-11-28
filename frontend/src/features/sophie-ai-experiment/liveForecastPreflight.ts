import { approvedLivePolicy } from "./liveModelMethodology";
import { verifyAuthenticatedUser, type AuthPort } from "../../lib/auth";
import type { ReadClient } from "./supabaseForecastRepository";
import { inspectAuthenticatedData } from "./authenticatedDataInspection";
import { PreparationValidationError, validatePreparationRequest } from "./authenticatedForecastPreparation";
import type { PreparationRequest } from "./authenticatedPreparationContract";
import { localV4ModelVersion } from "./localV4Inference";
import { v4ArtifactInspection } from "./v4InferenceReadiness";
import { artifactTrainingDataThrough } from "./colabPreparationBridge";

/** Bounded inspection through the existing authenticated client. Samples cannot
 * establish SQL constraints, business semantics, full coverage or readiness. */
export async function inspectLiveForecastPreflight(options: {
  client: ReadClient & { auth: Pick<AuthPort, "getUser"> }; request: PreparationRequest;
  today: string; signal?: AbortSignal;
}) {
  const base = { mode: options.request.mode, asOfDate: options.request.asOfDate, simulationId: options.request.simulationId ?? null, forecastReady: false as const, liveEnabled: false as const, inferenceExecuted: false as const };
  const identity = await verifyAuthenticatedUser(options.client.auth);
  if (identity.status !== "authenticated") return { ...base, status: identity.status === "error" ? "auth_error" : "authentication_required", blockers: [identity.reason], inspection: null };
  try { validatePreparationRequest(options.request, options.today); }
  catch (error) { return { ...base, status: "invalid_request", blockers: [error instanceof PreparationValidationError ? error.code : "INVALID_FORECAST_SCOPE"], inspection: null }; }
  const inspection = await inspectAuthenticatedData(options.client, options.signal);
  const blockers = [
    "POS_PRIMARY_UNIQUE_KEY_NOT_VERIFIED", "POS_CANCEL_REFUND_AND_COVERAGE_NOT_VERIFIED",
    "SIX_RAW_CONTEXT_MAPPINGS_AND_KNOWN_ON_COVERAGE_REQUIRED",
    "EXACT_ASOF_INVENTORY_AND_UNIT_CONVERSION_REQUIRED", "PENDING_PO_STATUS_AND_PACK_SIZE_NOT_VERIFIED",
    "MODEL_TRAINING_CUTOFF_NOT_VERIFIED_ASOF", "FULL_VALIDATED_SOURCE_BUNDLE_REQUIRED",
  ];
  if (!inspection.access.authenticated) blockers.unshift("AUTHENTICATION_REQUIRED");
  if (options.request.mode === "live" && options.request.asOfDate < artifactTrainingDataThrough) blockers.push("ARTIFACT_TRAINING_PERIOD_NOT_VALID_FOR_ASOF");
  for (const report of inspection.access.reports) if (report.status !== "success") blockers.push(`READ_${report.table}_${report.status.toUpperCase()}`);
  return { ...base, status: inspection.access.authenticated ? "blocked" : "authentication_required", blockers,
    inspection, futureRecordsPresent: inspection.ranges.some(range => range.maximum.day !== null && range.maximum.day > options.today), inspectedRowsUsedForInference: false as const,
    approvedLiveCandidate: { featureSchema: approvedLivePolicy.featureSchema,
      featureCount: approvedLivePolicy.featureOrder.length, approvalReference: approvedLivePolicy.approvalReference,
      validation: approvedLivePolicy.validation, quantitySemantics: "unverified" as const,
      trainingReady: false as const, deploymentEnabled: false as const,
      blockers: ["VERIFIED_LEGACY_NET_QUANTITY_AND_REFUND_RULE_REQUIRED", "SOURCE_COVERAGE_AND_GAP_POLICY_REQUIRED", "SEPARATE_VALIDATED_LIVE_ARTIFACT_REQUIRED"],
      // Context features excluded from Live13 do not become fabricated zeros.
      original50FeatureContextRequirementsApplyToCandidate: false },
    model: { modelVersion: localV4ModelVersion, featureCount: v4ArtifactInspection.featureColumns.length, trainingDataThroughDerived: artifactTrainingDataThrough, featureOrderReference: "approved model_info.json / existing V4 contract", liveFeatureParityVerified: false },
  };
}
