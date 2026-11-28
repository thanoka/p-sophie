import { getVerifiedServerContext } from "../../../../lib/supabase-server";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const { identity } = await getVerifiedServerContext();
    return Response.json({ authenticated: identity.status === "authenticated" }, { status: identity.status === "authenticated" ? 200 : identity.status === "error" ? 503 : 401, headers: { "Cache-Control": "private, no-store" } });
  } catch { return Response.json({ authenticated: false }, { status: 503, headers: { "Cache-Control": "private, no-store" } }); }
}
