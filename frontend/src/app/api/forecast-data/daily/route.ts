import { getVerifiedServerContext } from "@/lib/supabase-server";
import { readDailyForecast, runDailyForecast } from "@/lib/daily-forecast-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 360;
const headers = { "Cache-Control": "private, no-store" };
const authUnavailable = () => Response.json({ error: "AUTH_SERVICE_UNAVAILABLE" }, { status: 503, headers });
const authRequired = () => Response.json({ error: "AUTHENTICATION_REQUIRED" }, { status: 401, headers });
export async function GET() {
  const context = await getVerifiedServerContext().catch(() => null);
  if (!context || context.identity.status === "error") return authUnavailable();
  const { identity } = context;
  if (identity.status !== "authenticated") return authRequired();
  return Response.json({ result: await readDailyForecast(identity.user.id) }, { headers });
}
export async function POST(request: Request) {
  const context = await getVerifiedServerContext().catch(() => null);
  if (!context || context.identity.status === "error") return authUnavailable();
  const { client, identity } = context;
  if (identity.status !== "authenticated") return authRequired();
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "REQUEST_ORIGIN_MISMATCH" }, { status: 403, headers });
  try {
    const raw = await request.text();
    if (raw.length > 200) return Response.json({ error: "INVALID_DAILY_REQUEST" }, { status: 400, headers });
    const body = JSON.parse(raw);
    if (!body || Object.keys(body).some(key => key !== "horizonDays") || !Number.isInteger(body.horizonDays) || body.horizonDays < 1 || body.horizonDays > 56) return Response.json({ error: "INVALID_DAILY_REQUEST" }, { status: 400, headers });
    const result = await runDailyForecast(client, identity.user.id, body.horizonDays, request.signal);
    return Response.json({ result }, { headers });
  } catch (error) {
    const code = error instanceof Error && /^[A-Z_0-9:]+$/.test(error.message) ? error.message : "DAILY_FORECAST_UNAVAILABLE";
    return Response.json({ error: code }, { status: code === "DAILY_FORECAST_BUSY" ? 429 : 422, headers });
  }
}
