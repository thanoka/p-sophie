# Supabase authentication

Email/password sign-in uses the existing `getSupabaseClient()` singleton, now backed by `@supabase/ssr`. The supplied Login CSS and logo are unchanged. No signup, password reset, account creation, database writes, or policy changes are implemented. The password-recovery link explains that account recovery must currently go through the account administrator.

## Flow and server checks

1. Login validates email/password, displays loading/errors, and calls `signInWithPassword()`.
2. `getSession()` restores the local session; `getUser()` verifies identity with Supabase Auth. Neither the session's user object nor the reference policy UUID is an authorization gate.
3. The browser confirms `/api/auth/session/` before navigating Home with a full document request. Tokens and passwords are never returned by the application APIs or logged by application code.
4. `src/proxy.ts` verifies protected page/RSC/API requests with `getUser()` and propagates refreshed cookies. Unauthenticated pages redirect to `/login/`; APIs return 401. Auth responses use `private, no-store`.
5. The workspace layout and each new protected API also verify identity through the request-scoped server client. Future protected data handlers must call this server guard themselves; a client redirect is insufficient.
6. The client boundary restores and re-verifies sessions on load, auth changes, window focus, and a visible-page timer. A failed check blocks the workspace. Settings → Account provides local-session logout, without deleting Demo storage.

Cookie-backed browser and request-scoped server clients follow the [Supabase Next.js SSR guidance](https://supabase.com/docs/guides/auth/server-side/creating-a-client). Authorization relies on server-verified identity, consistent with the [Next.js authentication guidance](https://nextjs.org/docs/app/guides/authentication). Normal Supabase SSR browser cookies must remain accessible to its browser SDK; production cookies are Secure and SameSite=Lax. Do not put authenticated responses in a shared CDN cache.

## Runtime and configuration

From `frontend/`, use `npm run dev` for local HTTP development. For production use `npm run build` followed by `npm start`, behind HTTPS. `output: "export"` was removed because a static host cannot execute server guards, refresh sessions, or serve the protected APIs. An optional `STOCKSOPHIE_BUILD_DIR` supports isolated build verification; the default remains `.next`.

Only the existing public Project URL and publishable key are read. Browser and server use the same StockSophie project configuration and the user's actual session, never a Service Role key. No credentials were modified. `frontend/.env` is already Git-tracked: inspection found only the two expected public configuration variables, with no privileged credential detected. Do not add passwords, private keys, or tokens to that tracked file. Its existing tracking was not changed in this task.

## Read-only access diagnostics

After successful session verification the browser calls `/api/auth/read-access/`. The server uses the request's authenticated client to read at most one row per table: Menu, BOM, POS, Promotion, Festival_Calendar, SKU, SKU_Master, and Purchase_Orders. It reuses Phase 5A's bounded probe and returns only status, visible row count, column names/types, and whether the verified user matches the supplied policy reference. It does not expose the UUID, tokens, or row values. Matching the reference is diagnostic; other authenticated users can log in, and their RLS policies decide data access.

Results distinguish `success`, `empty_dataset`, `permission_denied`, `authentication_required`, `connection_error`, and `schema_mismatch`. A successful empty read means no rows are visible to this user; it does not prove the physical table is empty. These reads do not verify SQL grants/policy definitions or constraints. Those still require an authorized SQL metadata check; no grants or policies are altered here.

Forecast and Sophie AI remain in Demo mode. Read diagnostics do not feed live rows into Forecast, advice, or History and never create a purchase order.

## Manual browser verification

Owner-reported verification on 2026-11-24: Supabase Login, refresh/session restore,
logout, and protected routes passed. Settings → Account read all eight tables,
each HTTP 206 with one visible row, and the verified user matched the reference
policy account. This is the owner's Browser result, not an automated replay.
It verifies access, not global uniqueness, SQL column types, full date coverage,
POS net-sales semantics, or readiness for model inference.

Use the existing permitted account; enter credentials directly into the Login form, never in chat, source files, or terminal commands.

1. In a signed-out/private window, open `/forecast/`, `/settings/`, and `/api/auth/session/`. Expect a Login redirect for pages and 401 for the API.
2. Open `/login/`. Confirm the supplied logo, layout, theme/language controls, and password visibility still work. Submit missing fields and then an incorrect password; expect a local validation message or safe sign-in error and no Home redirect.
3. Sign in with the existing account. Expect a loading state, then Home only after browser and server identity verification.
4. Refresh Home and open a protected route directly. The session should recover. In Settings → Account expand **Read-only data access checks**. Record each table's status and the reference-account match result. SKU, SKU_Master and Purchase_Orders may differ from the other five tables because they have separate policies.
5. Confirm Forecast/Sophie AI V4 DEMO and existing History still work and are clearly Demo. Sign out in Settings → Account, then open/refresh a protected URL; expect Login. Demo data should remain available after signing in again.
6. Check browser console and network responses for unexpected errors without copying Authorization headers, cookies, passwords, or response tokens into reports.

Real-account login, refresh/logout and authenticated reads were verified manually
by the owner as recorded above; the implementation tests remain mocked. No real
account was created or credentials guessed. Production activation still requires
HTTPS server deployment and SELECT grants/RLS for all required users. Signup and
password-reset workflows remain outside this task.

## Automated verification

- `npm run test:auth`: mocked login success/failure, input validation, verified session restore, logout, auth failures, server proxy rejection, and read-only per-table result classification. No real Supabase requests or writes.
- `npm run typecheck`: whole-application TypeScript.
- `npm run build`: production compilation with server routes/proxy.
- Existing Phase 1–5A check scripts remain unchanged and cover Forecast, preparation, advice, Messenger, History, and live-read validation.
- A local production-server HTTP check verified Login and logo 200, protected pages 307, and both protected APIs 401 without a session. This is an HTTP access check, not a browser UI or real-account sign-in test.

Latest automated results: Auth 9/9; existing Phase 1–5A checks 102/102; whole-application TypeScript and isolated production build passed. The real Supabase Auth health endpoint returned HTTP 200 using the existing publishable configuration. Health success does not establish authenticated login or SELECT/RLS access. The project has no configured lint command, so no lint pass is claimed.

## Files changed in this authentication task

Modified existing files (8):

- `../README.md`
- `next.config.ts`
- `package.json`
- `package-lock.json`
- `src/app/(workspace)/layout.tsx`
- `src/features/login.tsx`
- `src/features/settings.tsx`
- `src/lib/supabase.ts`

Created files (12):

- `AUTHENTICATION.md`
- `scripts/check-auth.cjs`
- `src/proxy.ts`
- `src/app/api/auth/session/route.ts`
- `src/app/api/auth/read-access/route.ts`
- `src/components/auth-session-boundary.tsx`
- `src/components/auth-account-panel.tsx`
- `src/lib/auth.ts`
- `src/lib/auth.test.ts`
- `src/lib/auth-read-access.ts`
- `src/lib/supabase-config.ts`
- `src/lib/supabase-server.ts`

The pre-existing Login stylesheet replacement/deletion and supplied logo remain intact; their supplied CSS/logo hashes were checked unchanged. Existing uncommitted Phase 5A files and the repository error-metadata diff were not edited by this task. No files were staged or committed. Forecast Model, advice logic, Navbar and workspace route definitions were not changed. The workspace layout was deliberately wrapped with the required server/client authentication guards.
