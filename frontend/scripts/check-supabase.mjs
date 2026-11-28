const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

try {
  if (!projectUrl || !publishableKey) {
    throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in frontend/.env.");
  }

  const response = await fetch(new URL("/auth/v1/health", projectUrl), {
    headers: { apikey: publishableKey },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) throw new Error(`Supabase Auth returned HTTP ${response.status}.`);

  console.log(`Supabase connection OK (HTTP ${response.status}).`);
} catch (error) {
  const detail = error.cause?.code ? `${error.message} (${error.cause.code})` : error.message;
  console.error(`Supabase connection check failed: ${detail}`);
  process.exitCode = 1;
}
