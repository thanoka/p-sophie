import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "./supabase-config";

let client: SupabaseClient | undefined;

export function getSupabaseClient(): SupabaseClient {
  const { url, key } = getSupabasePublicConfig();
  client ??= createBrowserClient(url, key, { cookieOptions: { sameSite: "lax", secure: process.env.NODE_ENV === "production" } });
  return client;
}
