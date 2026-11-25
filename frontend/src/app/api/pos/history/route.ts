import { getVerifiedServerContext } from "../../../../lib/supabase-server";
import { readPosHistory } from "../../../../features/sales/pos-history";
import type { ReadClient } from "../../../../features/sophie-ai-experiment/supabaseForecastRepository";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const { client, identity } = await getVerifiedServerContext();
    if (identity.status !== "authenticated") return Response.json({ error: identity.status === "error" ? "AUTH_SERVICE_UNAVAILABLE" : "AUTHENTICATION_REQUIRED" }, { status: identity.status === "error" ? 503 : 401, headers });
    return Response.json(await readPosHistory(client as unknown as ReadClient, new Date(), AbortSignal.any([request.signal, AbortSignal.timeout(20000)])), { headers });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const permission = code === "permission_denied", auth = code === "authentication_required";
    return Response.json({ error: auth ? "AUTHENTICATION_REQUIRED" : permission ? "PERMISSION_DENIED" : "POS_READ_FAILED" }, { status: auth ? 401 : permission ? 403 : 503, headers });
  }
}
