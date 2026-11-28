import { getVerifiedServerContext } from "../../../../lib/supabase-server";
import { predictReferenceSimulation } from "../../../../lib/v4-python-process";
import { handleReferenceSimulation } from "../../../../features/sophie-ai-experiment/referenceSimulation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;
let busy = false;
export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const { client, identity } = await getVerifiedServerContext();
    if (identity.status !== "authenticated") return Response.json({ error: "AUTHENTICATION_REQUIRED" }, { status: identity.status === "error" ? 503 : 401, headers });
    if (busy) return Response.json({ error: "SIMULATION_BUSY", mode: "simulation" }, { status: 429, headers });
    busy = true;
    try { return await handleReferenceSimulation(request, { auth: client.auth, predict: predictReferenceSimulation }); }
    finally { busy = false; }
  } catch { return Response.json({ error: "SIMULATION_INFERENCE_UNAVAILABLE", mode: "simulation" }, { status: 503, headers }); }
}
