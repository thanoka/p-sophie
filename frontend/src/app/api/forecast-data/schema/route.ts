import { getVerifiedServerContext } from "../../../../lib/supabase-server";
import { getSupabasePublicConfig } from "../../../../lib/supabase-config";
export const dynamic = "force-dynamic";
/** Authorized metadata inspection only. Never query source records, SQL or schema mutations. */
export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const { client, identity } = await getVerifiedServerContext();
    if (identity.status !== "authenticated") return Response.json({ error: identity.status === "error" ? "AUTH_SERVICE_UNAVAILABLE" : "AUTHENTICATION_REQUIRED" }, { status: identity.status === "error" ? 503 : 401, headers });
    // getUser has already verified this identity. Session credentials stay server-side.
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) return Response.json({ error: "AUTHENTICATION_REQUIRED" }, { status: 401, headers });
    const config = getSupabasePublicConfig();
    const response = await fetch(`${config.url}/rest/v1/`, { cache: "no-store", headers: { apikey: config.key, Authorization: `Bearer ${data.session.access_token}`, Accept: "application/openapi+json" }, signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]) });
    if (!response.ok) return Response.json({ error: "AUTHORIZED_SCHEMA_METADATA_UNAVAILABLE", authenticated: true, upstreamStatus: response.status }, { status: response.status === 403 ? 403 : 503, headers });
    const body = await response.text();
    if (body.length > 2_000_000) throw Error("SCHEMA_SIZE_LIMIT");
    const document = JSON.parse(body) as { definitions?: Record<string, { properties?: Record<string, { type?: string; format?: string; description?: string }>; required?: string[] }> };
    if (!document.definitions || typeof document.definitions !== "object") throw Error("SCHEMA_FORMAT");
    const tables = Object.entries(document.definitions).map(([table, schema]) => ({ table,
      columns: Object.entries(schema.properties ?? {}).map(([name, value]) => ({ name, type: value.type ?? null, sqlType: value.format ?? null, required: schema.required?.includes(name) ?? false,
        primaryKeyHint: /<pk\/>/.test(value.description ?? ""), foreignKeyHint: /<fk/.test(value.description ?? "") })),
    }));
    return Response.json({ source: "authenticated_postgrest_openapi", scope: "exposed_role_visible_definitions_only", completeDatabaseCatalog: false, constraintsVerified: false,
      tables, preparedCandidates: tables.filter(row => /clean|weekly|feature|forecast|pipeline|ml_|run/i.test(row.table)).map(row => row.table),
      requiredNext: "Owner catalog export is required before declaring prepared roles absent or generating migration SQL." }, { headers });
  } catch { return Response.json({ error: "AUTHORIZED_SCHEMA_INSPECTION_FAILED" }, { status: 503, headers }); }
}
