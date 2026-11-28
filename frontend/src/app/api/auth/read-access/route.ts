import { getVerifiedServerContext } from "../../../../lib/supabase-server";
import { verifyAuthenticatedReads } from "../../../../lib/auth-read-access";
import type { ProbeClient } from "../../../../features/sophie-ai-experiment/supabaseLiveAccess";
import type { AuthPort } from "../../../../lib/auth";
export const dynamic = "force-dynamic";
export async function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const { client, identity } = await getVerifiedServerContext();
    if (identity.status !== "authenticated") return Response.json({ error: identity.status === "error" ? "AUTH_SERVICE_UNAVAILABLE" : "AUTHENTICATION_REQUIRED" }, { status: identity.status === "error" ? 503 : 401, headers });
    const result = await verifyAuthenticatedReads(client as unknown as ProbeClient & { auth: Pick<AuthPort, "getUser"> });
    return Response.json(result, { status: result.authenticated ? 200 : 401, headers });
  } catch { return Response.json({ error: "AUTH_READ_CHECK_FAILED" }, { status: 503, headers }); }
}
