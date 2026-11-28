import { getVerifiedServerContext } from "../../../../lib/supabase-server";
import { liveAssistantEvidence } from "../../../../lib/live-assistant-evidence";
import { answerLiveAssistant } from "../../../../features/sophie-ai-experiment/liveAssistantService";
import { bangkokToday } from "../../../../features/sophie-ai-experiment/authenticatedForecastPreparation";
import type { AssistantReadClient, LiveAssistantRequest } from "../../../../features/sophie-ai-experiment/liveAssistantContract";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "ORIGIN_MISMATCH" }, { status: 403, headers });
    const { client, identity } = await getVerifiedServerContext();
    if (identity.status !== "authenticated") return Response.json({ error: identity.status === "error" ? "AUTH_SERVICE_UNAVAILABLE" : "AUTHENTICATION_REQUIRED" }, { status: identity.status === "error" ? 503 : 401, headers });
    if (!request.headers.get("content-type")?.includes("application/json") || Number(request.headers.get("content-length")) > 4096) return Response.json({ error: "BOUNDED_JSON_REQUEST_REQUIRED" }, { status: 400, headers });
    const body = await request.text();
    if (Buffer.byteLength(body, "utf8") > 4096) return Response.json({ error: "REQUEST_TOO_LARGE" }, { status: 413, headers });
    let payload: LiveAssistantRequest;
    try { payload = JSON.parse(body); } catch { return Response.json({ error: "INVALID_JSON" }, { status: 400, headers }); }
    const result = await answerLiveAssistant({ request: payload, today: bangkokToday(new Date()), client: client as unknown as AssistantReadClient, evidence: liveAssistantEvidence, signal: AbortSignal.any([request.signal, AbortSignal.timeout(30000)]) });
    const status = result.status === "authentication_required" ? 401 : result.status === "permission_denied" ? 403 : result.status === "connection_error" ? 503 : result.status === "invalid_request" ? 400 : 200;
    return Response.json(result, { status, headers });
  } catch { return Response.json({ error: "ASSISTANT_REQUEST_FAILED" }, { status: 503, headers }); }
}
