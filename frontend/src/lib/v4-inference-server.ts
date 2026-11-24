import "server-only";
import { getVerifiedServerContext } from "./supabase-server";
import { forecastPreparationEvidence } from "./forecast-preparation-evidence";
import { bangkokToday, prepareAuthenticatedForecastData } from "../features/sophie-ai-experiment/authenticatedForecastPreparation";
import { executeAuthenticatedLocalV4 } from "../features/sophie-ai-experiment/localV4Inference";
import { predictWithLocalPython } from "./v4-python-process";
import type { PreparationRequest } from "../features/sophie-ai-experiment/authenticatedPreparationContract";
import type { ReadClient } from "../features/sophie-ai-experiment/supabaseForecastRepository";
import type { AuthPort } from "./auth";
import { buildColabModelInput } from "../features/sophie-ai-experiment/colabPreparationBridge";

/** Preparation entry point, not exposed as a production inference API. Main UI
 * remains unchanged. Live is blocked until six context tables and their known-on
 * coverage can be built from reviewed server evidence, never browser flags. */
export async function prepareLocalV4ForServer(request: PreparationRequest, signal?: AbortSignal) {
  const { client } = await getVerifiedServerContext();
  return executeAuthenticatedLocalV4({
    auth: client.auth, mode: request.mode, today: bangkokToday(new Date()),
    prepare: async () => {
      const result = await prepareAuthenticatedForecastData({ request, today: bangkokToday(new Date()), client: client as unknown as ReadClient & { auth: Pick<AuthPort, "getUser"> }, evidence: forecastPreparationEvidence, signal });
      // No approved item/archive/known-on mappings have been provided yet.
      // Use the real Phase 5B draft, never substitute prepared ZIPs or fixtures.
      const joined = buildColabModelInput({ preparation: result, runId: "supabase-v4-preparation", horizonWeeks: 1, mode: request.mode, context: null, evidence: null });
      return {
        input: joined.input,
        blockers: [...result.issues.filter(issue => issue.severity === "blocker").map(issue => issue.code), ...joined.blockers],
        audit: { contextKnownOnVerified: false, featureBuilderParityVerified: true, categoricalAndNaNHandlingVerified: true, runtimeVersionsPinned: true },
      };
    },
    predict: (input, origin) => predictWithLocalPython(input, origin, signal),
  });
}
