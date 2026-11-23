import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicConfig } from "./lib/supabase-config";
import { isPublicAuthPath, verifyAuthenticatedUser } from "./lib/auth";

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  response.headers.set("Cache-Control", "private, no-store");
  if (isPublicAuthPath(request.nextUrl.pathname)) return response;
  try {
    const { url, key } = getSupabasePublicConfig();
    const client = createServerClient(url, key, {
      cookieOptions: { sameSite: "lax", secure: process.env.NODE_ENV === "production" },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: init?.signal ?? AbortSignal.timeout(10000) }) },
      cookies: { getAll: () => request.cookies.getAll(), setAll: (changes, headers) => {
        changes.forEach(({ name, value }) => request.cookies.set(name, value));
        const previousCookies = response.cookies.getAll();
        const previousHeaders = response.headers;
        response = NextResponse.next({ request });
        previousCookies.forEach(cookie => response.cookies.set(cookie));
        previousHeaders.forEach((value, name) => { if (["cache-control", "expires", "pragma"].includes(name)) response.headers.set(name, value); });
        changes.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
      } },
    });
    const identity = await verifyAuthenticatedUser(client.auth);
    if (identity.status !== "authenticated") {
      const rejected = identity.status === "error"
        ? NextResponse.json({ error: "AUTH_SERVICE_UNAVAILABLE" }, { status: 503 })
        : request.nextUrl.pathname.startsWith("/api/")
        ? NextResponse.json({ error: "AUTHENTICATION_REQUIRED" }, { status: 401 })
        : NextResponse.redirect(new URL("/login/", request.url));
      response.cookies.getAll().forEach(cookie => rejected.cookies.set(cookie));
      response.headers.forEach((value, name) => { if (["cache-control", "expires", "pragma"].includes(name)) rejected.headers.set(name, value); });
      rejected.headers.set("Cache-Control", "private, no-store");
      return rejected;
    }
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ error: "AUTH_SERVICE_UNAVAILABLE" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon\\.ico$|robots\\.txt$|sitemap\\.xml$|meals/|fonts/).*)"] };
