import { getVerifiedServerContext } from "../../../../lib/supabase-server";
import { blockedOperations, operationsCapabilitiesForRole } from "../../../../features/operations/operations-capabilities";

export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const { client, identity } = await getVerifiedServerContext();
    if (identity.status !== "authenticated") {
      if (identity.status === "error") {
        return Response.json(blockedOperations, { status: 503, headers });
      }
      return Response.json({ ...blockedOperations, error: "AUTHENTICATION_REQUIRED" }, { status: 401, headers });
    }

    const { data: role, error } = await client.rpc("operations_role");
    if (error) {
      return Response.json({ ...blockedOperations, reason: "Operations permissions could not be verified." }, { status: 503, headers });
    }
    return Response.json(operationsCapabilitiesForRole(role), { headers });
  } catch {
    return Response.json({ ...blockedOperations, reason: "Operations capability verification is unavailable." }, { status: 503, headers });
  }
}
