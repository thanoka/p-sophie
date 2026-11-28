import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getSupabasePublicConfig } from "./supabase-config";
import { verifyAuthenticatedUser } from "./auth";

/** Request-scoped server client; never share sessions between users. */
export async function createServerSupabaseClient() {
  const { url, key } = getSupabasePublicConfig();
  const store = await cookies();
  return createServerClient(url, key, {
    cookieOptions: { sameSite: "lax", secure: process.env.NODE_ENV === "production" },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: init?.signal ?? AbortSignal.timeout(10000) }) },
    cookies: { getAll: () => store.getAll(), setAll: (changes) => {
      try { changes.forEach(({ name, value, options }) => store.set(name, value, options)); }
      catch { /* Server Components cannot write cookies; src/proxy.ts refreshes them. */ }
    } },
  });
}
export const getVerifiedServerContext = cache(async () => {
  const client = await createServerSupabaseClient();
  const identity = await verifyAuthenticatedUser(client.auth);
  return { client, identity };
});
export async function requireServerUser() {
  const context = await getVerifiedServerContext();
  if (context.identity.status !== "authenticated") redirect("/login/");
  return context;
}
