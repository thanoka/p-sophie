import "server-only";
import { forecastPreparationEvidence } from "./forecast-preparation-evidence";
import type { LiveAssistantEvidence } from "../features/sophie-ai-experiment/liveAssistantContract";

export const liveAssistantEvidence: LiveAssistantEvidence = {
  datasetClassification: "live",
  classificationReference: "Owner confirmation 2026-11-24: business data; future records must be excluded from Live.",
  preparation: forecastPreparationEvidence,
  // POS rules/keys, monetary semantics, stock thresholds, event known-on and
  // store columns stay absent until the team provides reviewed evidence.
};
