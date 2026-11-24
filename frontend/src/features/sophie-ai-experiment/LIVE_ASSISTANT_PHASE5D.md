# Phase 5D — read-only Supabase Assistant and V4 inference preparation

## Baseline

Phase 5C was committed separately after 137 tests and typecheck passed:
`b6ac773fc38d448c802847be8d46dc12764128c2`
(`feat(sophie-ai): add forecast and assistant tabs`). The owner had manually
verified clicking/switching both tabs. No unrelated changes were present.

On 2026-11-24 the owner confirmed that Supabase contains business data and that
future-dated records must be excluded from Live. This statement is recorded in
the new server-only evidence module. It does not confirm POS keys, cancellations,
refunds, currency, pack sizes, thresholds, event mappings, or store-column names.
The Phase 5B evidence module remains null and unchanged.

Phase 5D is finalized separately from the Phase 6 runtime. No database writes, schema/RLS/grant changes,
purchase orders, migrations, external LLM calls or model training are performed.
Login/Navbar/main routes, existing models, Phase 5B pipeline and Demo History
repository are unchanged. The sole new route is the requested read-only assistant API.

## Architecture and capability boundaries

The existing Messenger, two tabs, source selector, composer, suggested questions,
thread state and Demo History are reused. Live/Simulation answers are requested
from `POST /api/sophie-ai/assistant/` using same-origin session cookies. POST is
only the transport method: all database operations use SELECT. The API invokes
the existing verified server context and injects its per-user Supabase client;
the service additionally verifies getUser. No second client or login is created.

Every structured response contains Supabase source, source mode, as-of/range,
units, aggregation, RLS-visible/store scope, quality/codes, read completeness,
and bounded result rows. No raw POS/customer records or credentials are returned.
Live replies stay in component memory, not Demo History/local storage/Supabase.
Their requests and responses are bound to source, dates, metric and conversation
context. Network/auth/permission/invalid-response errors are explicit, retryable,
and never invoke the Demo loader. Source/date changes cancel pending requests.

Forecast's Live gate remains blocked pending V4 inference. Assistant availability
is independent, so a POS or model blocker does not disable stock reads. A global
Live selector is not a global Live Verified certification. Only an individual
validated capability response may display LIVE VERIFIED; partial and Simulation
responses have distinct labels. Today's unclosed data remains partial.

| Capability | Shipped availability | Required checks / remaining blocker |
| --- | --- | --- |
| Exact-day closing stock | Read on authenticated request | Complete one-query SKU and master reads, actual values, unique SKU/day, IDs and matching base units |
| High on-hand stock | Read on authenticated request | Top five per base unit, max 20; no cross-unit totals or forecast-surplus claim |
| Low stock | Needs owner evidence | Explicit per-SKU minimum, unit, known-on and reference; no threshold inferred from lead/safety days |
| Top/low selling by quantity | Needs POS rules/coverage | Completed-net rules, logical line identity, reviewed mapping/types and coverage; current evidence absent |
| Rank by net revenue | Additional blocker | Verified net-line revenue column and currency; no invented price/discount formula |
| Compare periods | Needs POS rules/coverage | Two explicit bounded windows; zero baseline percentage stays unknown |
| Promotion/Festival information | Needs exact mapping | ID/range/known-on mapping; later-known events excluded; no invented stock impact |
| Reorder data gaps | Explicit needs-data result | V4 demand, BOM/pack/PO/status/timing checks; no order amount or PO created |
| Forecast | Waiting | Verified Python V4 inference output required; no Demo forecast relabeled |

## Reading and temporal safety

Snapshot/catalog/event queries request only reviewed business columns, at most
1,000 rows, with exact visible counts. A response must contain the entire filtered
dataset in one request; a lower server cap or larger count blocks processing.
This atomic, bounded full read requires no invented pagination key. Empty means
no visible rows, not proof of a physically empty table. Stock reads use exact
`SKU.Date`, never aggregate Closing_Stock across days or duplicate SKU rows.
Missing master SKUs are not filled with zero; unmatched stock/master units block
output. Missing snapshot coverage produces a partial result rather than claiming
complete inventory.

Sales require trusted POS business/coverage evidence before reading or summing.
When a reviewed non-null PK/unique constraint is available, the existing repository
streams 500-row keyset batches (20,000-row/100-page cap per window). It requires
an owner-confirmed immutable revision because separate API calls are not an MVCC
snapshot. Counts alone cannot exclude same-count updates. Without that key, only
a complete single-query window of at most 1,000 rows is allowed; otherwise it
reports POS_STABLE_KEY_OR_NARROWER_RANGE_REQUIRED and exposes no partial totals.
Explicit-store requests use the complete one-query path and reviewed filters;
unmapped store requests are blocked. RLS always applies, including pagination.

All sales rows are audited for logical duplicate order lines, SKU mapping,
dates/units/numbers and reviewed status rules. Cancelled rows are excluded only
under explicit rules; refunds and unknown status values block net summaries.
Weekly Forecast preparation is not reused as a seven-day sales-ranking claim:
the assistant uses the existing repository's arbitrary bounded date window.
Ranks cover observed menus only; unobserved/zero-sales menu coverage is not
invented, and this limitation makes ranking quality partial. The original weekly
Forecast contract, adapters and Phase 5B source preparation remain intact.

Ranges are at most 31 days each, no later than selected as-of. The server derives
today in Asia/Bangkok. A Live request for a future as-of is rejected before data
queries. Explicit Simulation may read it, with SIMULATION/FUTURE DATASET labels
and a separate namespace. Earlier-day values never substitute for a missing day.
Default controls use yesterday to avoid claiming today's snapshot is closed.
Simple numeric day-count questions use that actual range, and out-of-limit ranges
are rejected rather than silently shortened. All returned metadata is checked
against the request in the client before display.

## Actual verification limits

Earlier owner-reported authenticated reads passed 8/8 tables with HTTP 206/one
row and matching policy UID. This is existing access evidence, not proof that
this new service has completed a fresh authenticated run. The agent did not
retrieve tokens/cookies or ask for a password. There is currently no newly
observed live stock amount/ranking to quote. Numeric examples in tests are
explicit fixtures, not actual Supabase results.

The new service's positive/negative reads and Browser/API error handling are
tested with injected authenticated mocks and mock HTTP responses. Actual
authenticated end-to-end Assistant use remains a manual Browser check. No UI
pass is inferred from SSR/static markup, unit tests or anonymous HTTP checks.

Validation: 21 Phase 5D tests plus 137 existing tests passed (158 total), whole-app
TypeScript and isolated production build passed. A real local production HTTP
request without cookies returned 401 from the new POST endpoint, Forecast returned
307 to Login, and Login returned 200, all with private/no-store responses. This
proves server-side unauthenticated rejection, not authenticated data correctness.
No dependency was installed; no lint pass is claimed (no configured lint command).

## Manual verification

1. Sign in normally, open Sophie AI → Ask Sophie → Live. Choose an actual past
   inventory date (for example 2026-11-23 if present). Ask `วัตถุดิบอะไรเหลือเท่าไร`.
2. Verify source/date/units/aggregation and category-specific quality. Check values
   against the authorized SQL/Database view. Missing, duplicate and unit issues
   must not produce a fabricated stock amount.
3. Ask `วัตถุดิบอะไรเหลือมาก`: rows must be ranked separately within base units,
   with no claim of forecast surplus or ability to produce other menus.
4. Ask low-stock, top/low selling, revenue, promotion, festival, reorder and Forecast
   questions. The current server evidence must report their specific blockers,
   while another inventory question still works. No actual net ranking is claimed.
5. Choose a future date in Live: expect a blocker. Explicitly choose Simulation:
   any data returned must carry a Simulation/Future Dataset label.
6. Switch sources/dates quickly while reading, retry after a network failure, and
   check no response appears in another source/window. Return explicitly to Demo
   and confirm both tabs, scenarios, expanded cards and saved Demo History remain.
7. Check Thai/English, desktop/mobile, keyboard tabs and console. No automatic
   order or remote History write should occur.

## Files

Modified existing UI only: `SophieChatDemo.tsx`, `sophie-demo.module.css`,
`sophieMessengerController.ts` (optional immutable-scope live request per message).

New: `liveAssistantContract.ts`, `liveAssistantIntent.ts`, `liveAssistantService.ts`,
`liveAssistantClient.ts`, `useLiveAssistantAnswers.ts`, `LiveAssistantAnswer.tsx`,
`liveAssistant.test.tsx`, `scripts/check-phase5d.cjs`, `v4InferenceReadiness.ts`,
`src/lib/live-assistant-evidence.ts`, `src/app/api/sophie-ai/assistant/route.ts`,
this document and `V4_INFERENCE_PHASE6_PLAN.md`.

## Next evidence needed

Run the already reviewed read-only Phase 5B SQL through the authorized team SQL
Editor. Confirm POS key/line grain, cancel/refund/net quantity semantics and RLS-
scoped window coverage. Confirm monetary columns/currency separately. Supply
dated stock thresholds, PO remaining/status/known-on definitions, pack/unit facts,
and exact Promotion/Festival known-on/archive mappings. Configure store/tenant
columns only with metadata/permission evidence. Do not send secret keys.

Then enable each capability independently through reviewed server evidence,
record actual authenticated results and parity checks, and complete the separate
Python feature-builder/runtime plan before enabling Live Forecast.
