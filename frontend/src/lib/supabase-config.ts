export function getSupabasePublicConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase public configuration is missing");
  if (new URL(url).hostname !== "hgzmglxmismrwvolvrpk.supabase.co" || !key.startsWith("sb_publishable_")) throw new Error("Expected Supabase project and publishable key required");
  return { url, key };
}
