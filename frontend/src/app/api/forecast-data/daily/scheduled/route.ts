import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { readDailyForecast, runDailyForecast } from "@/lib/daily-forecast-server";
import { dateOnly } from "@/features/sophie-ai-experiment/supabaseDataAdapter";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 360;
const headers = { "Cache-Control": "private, no-store" };

/** External scheduler: POST at 17:00 UTC daily (00:00 Bangkok). No database cron. */
export async function POST(request: Request) {
  const secret = process.env.STOCKSOPHIE_FORECAST_CRON_SECRET;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!secret || secret.length < 32) return Response.json({ error: "SCHEDULE_NOT_CONFIGURED" }, { status: 503, headers });
  const a = Buffer.from(secret), b = Buffer.from(supplied);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return Response.json({ error: "UNAUTHORIZED" }, { status: 401, headers });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.STOCKSOPHIE_FORECAST_SERVER_KEY;
  const owner = process.env.STOCKSOPHIE_FORECAST_OWNER_ID;
  if (!url || !key || !owner) return Response.json({ error: "SCHEDULE_DATABASE_ACCESS_NOT_CONFIGURED" }, { status: 503, headers });
  const now = new Date();
  const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", hourCycle: "h23" }).format(now);
  if (hour !== "00") return Response.json({ error: "OUTSIDE_BANGKOK_MIDNIGHT_WINDOW" }, { status: 409, headers });
  try {
    const previous = await readDailyForecast(owner);
    if (previous && dateOnly(previous.generatedAt) === dateOnly(now)) return Response.json({ runId: previous.runId, status: "already_completed" }, { headers });
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const result = await runDailyForecast(client, owner, previous?.horizonDays ?? 14, request.signal);
    return Response.json({ runId: result.runId, status: "completed" }, { headers });
  } catch (error) {
    const code = error instanceof Error && /^[A-Z_0-9:]+$/.test(error.message) ? error.message : "SCHEDULED_FORECAST_FAILED";
    return Response.json({ error: code }, { status: code === "DAILY_FORECAST_BUSY" ? 429 : 422, headers });
  }
}
