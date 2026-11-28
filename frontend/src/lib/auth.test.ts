import assert from "node:assert/strict";
import { test } from "node:test";
import { getPostLoginPath, loginWithPassword, restoreAuthentication, logoutCurrentSession, verifyAuthenticatedUser, validateLogin, type AuthPort } from "./auth";
import { verifyAuthenticatedReads } from "./auth-read-access";
import type { ProbeClient } from "../features/sophie-ai-experiment/supabaseLiveAccess";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";

function mockAuth(): AuthPort & { calls: string[]; signedIn: boolean; authError: boolean } {
  return {
    calls: [], signedIn: false, authError: false,
    async signInWithPassword(input) { this.calls.push("signIn"); assert.equal(input.email, "fixture@example.test"); this.signedIn = !this.authError; return { error: this.authError ? { code: "invalid_credentials" } : null }; },
    async getSession() { this.calls.push("getSession"); return { data: { session: this.signedIn ? { untrustedUser: "not-authoritative" } : null }, error: null }; },
    async getUser() { this.calls.push("getUser"); return { data: { user: this.signedIn && !this.authError ? { id: "fixture-user-not-policy-reference" } : null }, error: this.authError ? { status: 401 } : null }; },
    async signOut(options) { assert.equal(options.scope, "local"); this.calls.push("signOut"); this.signedIn = false; return { error: null }; },
  };
}
test("Login Success requires signIn, persisted Session and server-verified User", async () => {
  const auth = mockAuth(); const result = await loginWithPassword(auth, " fixture@example.test ", "fixture password");
  assert.equal(result.status, "authenticated"); assert.deepEqual(auth.calls, ["signIn", "getSession", "getUser"]);
  assert.doesNotMatch(JSON.stringify(result), /password|token|untrustedUser/);
});
test("Missing Credentials and invalid email are rejected before calling Auth", async () => {
  const auth = mockAuth();
  for (const [email, password] of [["", ""], ["fixture@example.test", ""], ["invalid", "fixture"]]) assert.equal((await loginWithPassword(auth, email, password)).status, "error");
  assert.deepEqual(auth.calls, []); assert.equal(validateLogin("fixture@example.test", " "), null); // Passwords are not trimmed.
});
test("Invalid Credentials returns a safe error without credential/session disclosure", async () => {
  const auth = mockAuth(); auth.authError = true;
  const result = await loginWithPassword(auth, "fixture@example.test", "fixture password");
  assert.deepEqual(result, { status: "error", reason: "INVALID_CREDENTIALS" }); assert.deepEqual(auth.calls, ["signIn"]);
});
test("Session Restore uses getUser and does not trust a local Session object", async () => {
  const auth = mockAuth(); auth.signedIn = true;
  assert.equal((await restoreAuthentication(auth)).status, "authenticated");
  auth.authError = true; assert.equal((await restoreAuthentication(auth)).status, "unauthenticated");
  auth.signedIn = false; auth.calls = []; assert.equal((await restoreAuthentication(auth)).status, "unauthenticated"); assert.deepEqual(auth.calls, ["getSession"]);
});
test("Logout ends only the current session and verifies local Session removal", async () => {
  const auth = mockAuth(); auth.signedIn = true;
  assert.deepEqual(await logoutCurrentSession(auth), { success: true }); assert.equal(auth.signedIn, false);
  assert.deepEqual(auth.calls, ["signOut", "getSession"]);
  assert.deepEqual(await logoutCurrentSession({ ...auth, signOut: async () => ({ error: { status: 500 } }) }), { success: false });
});
test("Auth errors and restored-session failures fail closed", async () => {
  const auth = mockAuth();
  assert.deepEqual(await restoreAuthentication({ ...auth, getSession: async () => ({ data: { session: null }, error: { status: 500 } }) }), { status: "error", reason: "SESSION_RESTORE_FAILED" });
  assert.equal((await verifyAuthenticatedUser({ getUser: async () => { throw Error("network"); } })).status, "error");
  assert.equal((await verifyAuthenticatedUser({ getUser: async () => ({ data: { user: null }, error: { status: 503 } }) })).status, "error");
  assert.equal((await verifyAuthenticatedUser({ getUser: async () => ({ data: { user: null }, error: { status: 401 } }) })).status, "unauthenticated");
  assert.equal((await loginWithPassword({ ...auth, signInWithPassword: async () => { throw Error("network"); } }, "fixture@example.test", "fixture password")).status, "error");
});
test("read-only RLS verification skips unauthenticated queries and allows other authenticated users", async () => {
  const auth = mockAuth(); const calls: string[] = [];
  const client: ProbeClient & { auth: AuthPort } = { auth, from(table) { calls.push(table); return { select() { return { limit(count) { assert.equal(count, 1); return { abortSignal: async () => table === "SKU" ? { status: 403, error: { code: "42501" }, data: null } : { status: 200, error: null, data: [], count: 0 } }; } }; } }; } };
  assert.equal((await verifyAuthenticatedReads(client)).authenticated, false); assert.equal(calls.length, 0);
  auth.signedIn = true;
  const result = await verifyAuthenticatedReads(client);
  assert.equal(result.authenticated, true); assert.equal(result.userMatchesPolicyReference, false); assert.equal(result.reports.length, 8);
  assert.equal(result.reports.find(row => row.table === "SKU")!.status, "permission_denied");
  assert.equal(result.reports.find(row => row.table === "Menu")!.status, "empty_dataset");
  assert.doesNotMatch(JSON.stringify(result), /fixture-user|password|access_token|refresh_token/);
});
test("proxy protects direct page/RSC/API access while login and the customer QR page remain public", async () => {
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL, oldKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const originalFetch = globalThis.fetch; let network = 0;
  globalThis.fetch = async () => { network++; throw Error("No network allowed in unit tests"); };
  try {
    for (const path of ["/", "/forecast/?source=simulation", "/settings/"]) {
      const result = await proxy(new NextRequest("http://localhost:3000" + path, { headers: { RSC: "1", Cookie: "theme=dark" } }));
      assert.equal(result.status, 307);
      const location = new URL(result.headers.get("location")!);
      assert.equal(location.origin, "http://localhost:3000");
      assert.equal(location.pathname, "/login/");
      assert.equal(getPostLoginPath(location.searchParams.get("next")), path);
      assert.match(result.headers.get("cache-control")!, /no-store/);
    }
    const api = await proxy(new NextRequest("http://localhost:3000/api/auth/read-access/"));
    assert.equal(api.status, 401); assert.deepEqual(await api.json(), { error: "AUTHENTICATION_REQUIRED" });
    assert.equal((await proxy(new NextRequest("http://localhost:3000/login/"))).status, 200);
    const guest = await proxy(new NextRequest("http://localhost:3000/pos/scan/"));
    assert.equal(guest.status, 200);
    assert.match(guest.headers.get("cache-control")!, /no-store/);
    const privatePos = await proxy(new NextRequest("http://localhost:3000/pos/"));
    assert.equal(privatePos.status, 307);
    assert.equal(privatePos.headers.get("location"), "http://localhost:3000/login/?next=%2Fpos%2F");
    const scheduled = await proxy(new NextRequest("http://localhost:3000/api/forecast-data/daily/scheduled/", { method: "POST" }));
    assert.equal(scheduled.status, 200);
    assert.equal(network, 0);
  } finally { globalThis.fetch = originalFetch; if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl; if (oldKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = oldKey; }
});

test("post-login destinations stay in the workspace", () => {
  for (const path of [null, "https://elsewhere.test/", "//elsewhere.test/", "/\\elsewhere.test", "/a/..//elsewhere.test", "/\t/elsewhere.test", "/login/?next=/forecast/", "/pos/scan/", "/api/auth/session/", "/_next/static/asset"]) {
    assert.equal(getPostLoginPath(path), "/");
  }
  assert.equal(getPostLoginPath("/purchasing/?view=suppliers#active"), "/purchasing/?view=suppliers#active");
});

test("the proxy verifies both whole and chunked Supabase sessions before opening a page", async () => {
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL, oldKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://hgzmglxmismrwvolvrpk.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_fixture_only";
  const originalFetch = globalThis.fetch;
  const name = "sb-hgzmglxmismrwvolvrpk-auth-token";
  const session = "base64-" + Buffer.from(JSON.stringify({
    access_token: "fixture-access-token",
    refresh_token: "fixture-refresh-token",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: "fixture-user" },
  })).toString("base64url");

  let verifications = 0;
  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /\/auth\/v1\/user$/);
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture-access-token");
    verifications++;
    return Response.json({ id: "fixture-user" });
  };
  try {
    const cookies = [
      name + "=" + session,
      name + ".0=" + session.slice(0, 40) + "; " + name + ".1=" + session.slice(40),
    ];
    for (const Cookie of cookies) {
      const response = await proxy(new NextRequest("http://localhost:3000/forecast/", { headers: { Cookie } }));
      assert.equal(response.status, 200);
    }
    assert.equal(verifications, 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = oldKey;
  }
});

test("authenticated read checks report Success, Empty, Auth Error and Permission independently", async () => {
  const client: ProbeClient & { auth: Pick<AuthPort, "getUser"> } = {
    auth: { async getUser() { return { data: { user: { id: "81ffc394-f8e5-4f1d-923d-d253414429f1" } }, error: null }; } },
    from(table) { return { select() { return { limit(count) {
      assert.equal(count, 1);
      return { abortSignal: async () => {
        if (table === "SKU") return { status: 401, data: null, error: { code: "PGRST301" } };
        if (table === "SKU_Master") return { status: 403, data: null, error: { code: "42501" } };
        if (table === "Purchase_Orders") return { status: 200, data: [], error: null };
        const row = table === "Menu" ? { SKU_ID: "fixture", SKU_Name: "fixture menu" }
          : table === "BOM" ? { Menu_SKU_ID: "fixture", Ingredient_SKU_ID: "fixture", Quantity: 1, UOM: "g", "Unit_Cost ($)": 1, "Extended_Cost ($)": 1 }
          : table === "POS" ? { Order_DateTime: "2026-01-01", Menu_SKU_ID: "fixture", Quantity: 1, Promotion_ID: null }
          : { fixture: "not returned to caller" };
        return { status: 200, data: [row], error: null };
      } };
    } }; } }; },
  };
  const result = await verifyAuthenticatedReads(client);
  assert.equal(result.userMatchesPolicyReference, true);
  for (const table of ["Menu", "BOM", "POS", "Promotion", "Festival_Calendar"]) assert.equal(result.reports.find(row => row.table === table)?.status, "success");
  assert.equal(result.reports.find(row => row.table === "SKU")?.status, "authentication_required");
  assert.equal(result.reports.find(row => row.table === "SKU_Master")?.status, "permission_denied");
  assert.equal(result.reports.find(row => row.table === "Purchase_Orders")?.status, "empty_dataset");
  assert.doesNotMatch(JSON.stringify(result), /not returned to caller|81ffc394|access_token|refresh_token/);
});
