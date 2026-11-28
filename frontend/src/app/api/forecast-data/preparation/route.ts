import { getVerifiedServerContext } from "../../../../lib/supabase-server";
import { forecastPreparationEvidence } from "../../../../lib/forecast-preparation-evidence";
import { inspectAuthenticatedData } from "../../../../features/sophie-ai-experiment/authenticatedDataInspection";
import { inspectLiveForecastPreflight } from "../../../../features/sophie-ai-experiment/liveForecastPreflight";
import { bangkokToday, prepareAuthenticatedForecastData } from "../../../../features/sophie-ai-experiment/authenticatedForecastPreparation";
import type { PreparationRequest } from "../../../../features/sophie-ai-experiment/authenticatedPreparationContract";
import type { ReadClient } from "../../../../features/sophie-ai-experiment/supabaseForecastRepository";
import type { AuthPort } from "../../../../lib/auth";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const { client, identity } = await getVerifiedServerContext();
    if (identity.status !== "authenticated") return Response.json({ error: identity.status === "error" ? "AUTH_SERVICE_UNAVAILABLE" : "AUTHENTICATION_REQUIRED" }, { status: identity.status === "error" ? 503 : 401, headers });
    const query = new URL(request.url).searchParams;
    const action = query.get("action") ?? "inspect";
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(45000)]);
    const reader = client as unknown as ReadClient & { auth: Pick<AuthPort, "getUser"> };
    if (action === "inspect") return Response.json(await inspectAuthenticatedData(reader, signal), { headers });
    if (!["prepare", "phase7"].includes(action) || !["live", "simulation"].includes(query.get("mode") ?? "")) return Response.json({ error: "EXPLICIT_ACTION_AND_SOURCE_MODE_REQUIRED" }, { status: 400, headers });
    const scope: PreparationRequest = { mode: query.get("mode") as "live" | "simulation", asOfDate: query.get("asOfDate") ?? "", historyStart: query.get("historyStart") ?? "", ...(query.has("simulationId") ? { simulationId: query.get("simulationId")! } : {}) };
    if (action === "phase7") {
      const result = await inspectLiveForecastPreflight({ client: reader, request: scope, today: bangkokToday(new Date()), signal });
      return Response.json(result, { status: result.status === "authentication_required" ? 401 : result.status === "auth_error" ? 503 : result.status === "invalid_request" ? 400 : 422, headers });
    }
    const result = await prepareAuthenticatedForecastData({ request: scope, today: bangkokToday(new Date()), client: reader, evidence: forecastPreparationEvidence, signal });
    const status = result.status === "authentication_required" ? 401 : result.status === "permission_denied" ? 403 : result.status === "connection_error" ? 503 : ["ready", "incomplete"].includes(result.status) ? 200 : 422;
    return Response.json(result, { status, headers });
  } catch { return Response.json({ error: "PREPARATION_UNAVAILABLE" }, { status: 503, headers }); }
}
