import "server-only";
import { getVerifiedServerContext } from "./supabase-server";
import { forecastPreparationEvidence } from "./forecast-preparation-evidence";
import { bangkokToday, prepareAuthenticatedForecastData } from "../features/sophie-ai-experiment/authenticatedForecastPreparation";
import { executeAuthenticatedLocalV4 } from "../features/sophie-ai-experiment/localV4Inference";
import { predictWithLocalPython } from "./v4-python-process";
import type { PreparationRequest } from "../features/sophie-ai-experiment/authenticatedPreparationContract";
import type { ReadClient } from "../features/sophie-ai-experiment/supabaseForecastRepository";
import type { AuthPort } from "./auth";

/** Preparation entry point, not exposed as a production inference API. Main UI
 * remains unchanged. Live is blocked until six context tables and their known-on
 * coverage can be built from reviewed server evidence, never browser flags. */
export async function prepareLocalV4ForServer(request: PreparationRequest, signal?: AbortSignal) {
  const { client } = await getVerifiedServerContext();
  return executeAuthenticatedLocalV4({
    auth: client.auth, mode: request.mode, today: bangkokToday(new Date()),
    prepare: async () => {
      const result = await prepareAuthenticatedForecastData({ request, today: bangkokToday(new Date()), client: client as unknown as ReadClient & { auth: Pick<AuthPort, "getUser"> }, evidence: forecastPreparationEvidence, signal });
      return {
        input: null,
        blockers: [...result.issues.filter(issue => issue.severity === "blocker").map(issue => issue.code), "SIX_VALIDATED_RAW_CONTEXT_TABLES_AND_KNOWN_ON_COVERAGE_REQUIRED"],
        audit: { contextKnownOnVerified: false, featureBuilderParityVerified: true, categoricalAndNaNHandlingVerified: true, runtimeVersionsPinned: true },
      };
    },
    predict: (input, origin) => predictWithLocalPython(input, origin, signal),
  });
}
