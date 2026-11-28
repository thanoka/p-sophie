# Phase 4 — local Demo Forecast & Advice History

## Browser verification and Phase 3 commit gate

The user confirmed manual Browser tests passed for Phase 3 Shortage, Surplus,
Reorder, Warning, Data Quality, Unknown PO, Expand/Collapse and switching back to
Workspace Demo. No repeat Browser automation is required. Earlier tool discovery
reported `The browser access host is unavailable`; server-render tests alone were
never treated as Browser verification. Separate language/small-screen/console
checks were not explicitly confirmed.

Phase 3 commit: `3248928b893cb96e757538d3f4c054fef497922d`. Its seven-file snapshot
was separately Typechecked and passed all 10 Messenger tests without History
modules. Index-only staging separated the shared-file hunks without resetting or
overwriting working files.

Phase 4 History UI status: **Manual Browser Test Pending**. Unit/mock persistence
and server-render tests are separate evidence. Its commit adds only History files
and the remaining History integration hunks in SophieChatDemo.tsx and
AdviceMessengerCards.tsx; Phase 3 alone does not import History modules.

## UI usage

In the existing Sophie AI Messenger, choose **V4 DEMO**, open a card's details,
then click **Save Viewed to Demo History**. Merely rendering a card or expanding a
group does not record it as viewed. The explicit save records the actual save
time with a null operator because this demo has no authenticated identity.

Select **Demo History** in the same Messenger. Filter by decision status, advice
type or Forecast Run ID; sort oldest/newest. Dates are displayed in Asia/Bangkok.
Saved cards show computation details/limitations, source labels, forecast/model
and snapshot IDs, and every decision event with its time, operator and optional
reason. History retains the saved language/text; changing UI language does not
rewrite old records.

Viewed → Acknowledged → Approved/Rejected is supported. Viewed may go directly to
Approved/Rejected. Approval and rejection are terminal in this demo; retrying the
same status is idempotent. Reasons are optional for both approval and rejection.
Blank/missing reasons remain null and display Not provided. No PO, stock update,
network request or Supabase write occurs on any decision.

### Manual Browser checklist for History (not yet reported as passed)

1. Open Sophie AI → V4 DEMO → Complete sample data. Expand the Beef Shortage card
   and click Save Viewed to Demo History. Open Demo History: verify one Viewed
   entry, the displayed actual save time (Asia/Bangkok), run/model/snapshot IDs,
   DEMO label and Unknown operator.
2. Select Acknowledge, then optionally enter an approval reason and select Approve.
   Expand the audit trail: expect Viewed → Acknowledged → Approved with separate
   timestamps and the supplied reason. No PO should appear or be created.
3. Save a different card (for example Potato Surplus), open Demo History and
   Reject with an optional reason. Verify the reason in its audit trail. Repeat
   with another card and no reason: expect Not provided, not an invented reason.
4. Reopen an already saved card: its save button is disabled and entry count
   unchanged. Refresh the page and return to V4 DEMO → Demo History: records and
   decisions should survive. Language changes must not create duplicate advice.
5. Exercise status/type/run filters, oldest/newest sorting, expanded details and
   narrow-screen layout; inspect Browser console. Return to Workspace Demo and
   confirm the original shared analysis remains intact. Terminal Approved/Rejected
   records are not editable in this demo.

Simulation/Live namespaces and persistence failures are covered by automated
mock tests; the current Messenger intentionally exposes only Demo History.

## Files

New:

- `adviceHistoryRepository.ts`: existing MessengerAdviceSnapshot/engine contract
  reused in a versioned entry, source validation, immutable saved computation,
  event trail, deduplication, filtering/sorting, memory/demo-storage repositories.
- `AdviceHistoryDemo.tsx`: browser storage lifecycle and source-isolated Messenger
  tabs/actions with explicit error states.
- `AdviceHistoryView.tsx`: saved records, decision input, filters and audit details.
- `adviceHistoryRepository.test.tsx`: repository and server-rendered UI tests.
- `scripts/check-advice-history.cjs`: test runner and full synthetic JSON example.
- This document.

Modified for Phase 4:

- `SophieChatDemo.tsx`: replaces the V4 card component with the local History
  wrapper and updates the old no-history limitation text.
- `AdviceMessengerCards.tsx`: optional explicit Save Viewed action and saved flag.

The existing Phase 3 files also remain uncommitted. No Forecast, model, old advice
engine, SharedAnalysisProvider, login/logo, navbar, layout, route, dependency,
credential, database or policy changes are part of this phase.

## Data contract

`AdviceHistoryEntry` includes schemaVersion, deterministic history/advice IDs,
adviceType, Forecast Run ID, modelVersion, asOfDate, snapshotId, sourceType, mode,
recordedAt, updatedAt, status, explicit `mode` and nullable `simulationId`, a saved card, the full detached
MessengerAdviceSnapshot (including engine calculations) and an event array.
Each event has status, occurredAt, actor and reason. Actor is supplied by the
caller or null; this UI never invents one.

The full entry is immutable except for appended decision events and their
summary status/update time. Returned objects are detached clones. Duplicate
Advice IDs preserve the first saved computation and decision instead of replacing
them on rerenders/language changes. Revised calculations must use a new inventory
snapshot/run identity; the dedup key is not a content hash or model revision ID.

After running the test runner, see the complete synthetic entry at:

`frontend/node_modules/.cache/advice-history-phase4/demo-history-example.json`

Example projection (full nested Advice IDs and result payload are in that file):

```json
{
  "schemaVersion": "1.0.0",
  "adviceType": "shortage",
  "forecastRunId": "fixture-v4-1",
  "modelVersion": "fixture-only",
  "asOfDate": "2026-11-22",
  "snapshotId": "fixture-snapshot-complete",
  "sourceType": "demo",
  "mode": "demo",
  "recordedAt": "2026-11-23T10:00:00+07:00",
  "updatedAt": "2026-11-23T10:01:00+07:00",
  "status": "rejected",
  "events": [
    { "status": "viewed", "occurredAt": "2026-11-23T10:00:00+07:00", "actor": null, "reason": null },
    { "status": "rejected", "occurredAt": "2026-11-23T10:01:00+07:00", "actor": null, "reason": "Synthetic example: review supplier timing" }
  ]
}
```

These example timestamps/reasons are explicitly synthetic test inputs, not a
claim that the user viewed/rejected advice at those times. Browser UI uses the
actual current clock for save/decision events, independently of fixture generation
dates and simulation as-of dates.

## Persistence and safety limits

History execution mode is explicitly `demo`, `simulation` or `live`, separate
from the V4 contract's unchanged `sourceType: demo | model`. Never infer execution
mode from the current date, as-of, or Supabase URL; a Supabase dataset can itself
be simulation data.

| Mode | Required provenance | Storage in this phase |
| --- | --- | --- |
| demo | demo engine source, explicit/default Demo origin, no simulation ID | Existing `stocksophie-advice-history-demo-v1` key or memory |
| simulation | demo engine source, explicit Simulation origin and matching nonempty simulation ID | Separate `stocksophie-advice-history-simulation-v1:<encoded-id>` key or memory |
| live | model engine source, Supabase data source, explicit Live origin, no simulation ID | Memory only; browser persistence rejected |

The existing Messenger remains Demo-only. It rejects an injected Simulation/Live
repository instead of silently saving those records as Demo. Simulation IDs
separate experiments even when their Forecast/Advice IDs are the same; decisions
in one namespace cannot update another. Choosing a repository alone does not
reclassify a snapshot: Simulation/Live create calls require matching origin data.
These are application-level provenance checks, not proof of authenticated source;
an authorized server must enforce trusted source metadata in a real deployment.

Existing v1 Demo storage and history IDs are retained. Legacy entries missing
`simulationId` read as null in memory; reading does not rewrite, clear or delete
the stored payload. No Demo-to-Simulation/Live migration is automatic.

## Replaceable repository boundary

`AdviceHistoryRepository` is an asynchronous, storage-neutral port exposing
`mode`, `simulationId`, `list`, `create` and `transition`. The existing local
repository keeps all validation, deduplication and audit logic.
`asAsyncAdviceHistoryRepository` wraps it without creating another History module.
`AdviceHistoryDemo` consumes that async interface through `repositoryFactory`,
awaits operations, handles rejected saves, and never assumes a network operation
completed synchronously. History decision controls accept async results too.

```ts
const local = createAdviceHistoryRepository("demo", window.localStorage);
const port: AdviceHistoryRepository = asAsyncAdviceHistoryRepository(local);
await port.create(snapshot, adviceId, new Date().toISOString(), null,
  { mode: "demo", simulationId: null });

const simulation = asAsyncAdviceHistoryRepository(
  createAdviceHistoryRepository("simulation", storage, "experiment-01"));
await simulation.create(snapshot, adviceId, timestamp, null,
  { mode: "simulation", simulationId: "experiment-01" });
```

A future Supabase/server adapter can implement this port and be supplied at the
composition boundary. No Supabase adapter, table name, credentials or database
write is implemented here. Do not implement remote persistence by downloading and
replacing the entire local-storage JSON blob: it needs server-side atomic create,
namespace-scoped uniqueness, authorized append-only status transitions and bounded
data reads. Client event time/actor inputs are candidates only; a future server
must use verified identity and authoritative timestamps. There is no silent remote
failure fallback into Demo storage.

Every read validates schema, provenance, card identities/calculations and audit
transitions. Corrupt/unsupported/duplicate data causes a visible error and is not
deleted or overwritten. Writes precede memory mutation; storage-full or denied
writes never show success. Storage errors do not silently fall back to empty
memory and pretend persistence worked. Other-tab storage events refresh the list.

This is a local demo, not a tamper-proof or access-controlled audit system. A user
can modify/clear browser storage; private mode, quota and origin changes affect
retention. Multiple tabs can race (no cross-tab transaction/locking). Adapter text
changes may require an explicit versioned snapshot migration because saved card
shape/identity is revalidated. No automatic destructive migration is provided.

## Tests / verification

Run from frontend:

```text
node src/features/sophie-ai-experiment/scripts/check-advice-history.cjs
node src/features/sophie-ai-experiment/scripts/check-advice-messenger.cjs
node src/features/sophie-ai-experiment/scripts/check-suggest-advice.cjs
npm.cmd run typecheck -- --incremental false
```

Tests cover create, duplicate Advice ID, locale/retry deduplication, transitions,
approval/rejection, missing/optional reasons, actor provenance, Demo/Simulation/Live isolation,
sorting/filtering, invalid dates/numbers/IDs/provenance, backward timestamps,
persisted reload, corrupt/duplicate storage, write failures, saved UI labels and
audit trail rendering. Browser persistence reload and real click flows are still
pending an available Browser tool; mock storage tests are reported separately.
The expanded suite also covers per-simulation namespaces, explicit origin checks,
legacy Demo retention and the same async port exercised with local storage and a
delayed mock backend. History suite: 14 tests.

## Before Supabase integration

1. Complete actual Browser scenarios, console and small-screen QA; separate and
   review Phase 3/4 commit hunks.
2. Confirm actual schema/PK/unique keys and authorized RLS/grants without changing
   database settings in this phase.
3. Agree server-authenticated actor identity, server event timestamps, immutable
   result/artifact fingerprints, approval semantics and reason/retention policy.
4. Design server-enforced idempotency, revision keys, event transitions and
   concurrent-write protection; local storage cannot provide these guarantees.
5. Preserve Demo/Simulation/Live isolation and explicit source labels when migrating. Obtain
   separate authorization for any tables/migrations or real persistence.
6. Validate the real Forecast/BOM/inventory/PO data pipeline. History approval must
   remain separate from actual purchasing execution.

## Phase 5 preparation — read-only findings, no production integration

Actual requests used only the configured publishable key, with no bearer session
or privileged key. Environment URL matches `hgzmglxmismrwvolvrpk`. Key values were
not logged and environment files were not modified/staged.

| GET endpoint | Result |
| --- | --- |
| `/auth/v1/health` | 200 |
| `/rest/v1/` with OpenAPI Accept | 401, `Secret API key required` |
| `/rest/v1/Menu?select=SKU_ID&limit=0` | 200 |
| `/rest/v1/POS?select=Menu_SKU_ID&limit=0` | 200 |
| `/auth/v1/user` without Bearer token | 401, valid Bearer token required |
| POS / Promotion / Festival_Calendar with CSV `select=*&limit=0` | 200, empty body; no schema headers obtained |

No table rows or private user data were retrieved. These zero-row requests do not
prove RLS permits all rows, nor that any table is physically empty. The OpenAPI
401 is specific to that metadata request/key context; it is not evidence that all
Data API table reads are forbidden. The exact gateway setting requires owner-side
configuration/log review. Auth user 401 is expected without an access token.
No Supabase sign-in/session handling is implemented in the current Login code;
the screen navigates into a demo workspace without authenticating. Existing
Browser credential/session storage was not inspected.

### Contracts / missing metadata

Phase 1.5 has parsers, known-column mappings, scope/snapshot checks, menu-SKU and
weekly aggregation gates. Promotion/Festival exact column bindings and known-on
fields are still unverified. Every real repository table still needs an authorized
column/type manifest and verified non-null PK/unique ordering key. Mock keys such
as `mock_line_id` are not claims about production POS. Confirm menu availability,
completed/cancelled/refunded POS semantics, inventory SKU/day versus batch grain,
units/pack conversion, PO status/remaining quantity and receipt timing before Live.

POS reads use default 500-row pages (maximum 1,000) with stable unique ordering,
actual returned offsets, exact filtered counts, duplicate-key checks and page
ceilings. Browser collection stops above 10,000 rows. Stream larger date windows
in a trusted batch worker, not a single Browser request. Actual POS unique keys
are unknown: obtain a line-level non-null unique key or verified composite key;
Order_DateTime/Menu_SKU_ID alone are not assumed unique. Confirm keys for all
other tables too; `(Date, SKU_ID)` is only a mock/example inventory grain until
verified. Offset pagination cannot detect all same-count concurrent edits; use a
stable read snapshot/export for reproducible model jobs, and review keyset paging
when the true key is known.

Python V4 needs run/model identity, Sunday as-of, horizon 1–8 weeks, exact ordered
50-feature metadata and Monday `week_start, sku_id, target_qty` history. Supply
the six raw context tables: `promotion`, `promotion_items`, `promotion_archive`,
`promo_archive_items`, `festival_calendar`, `menu`, including known-on semantics.
The item/archive contexts are not implemented by the current read repository.
Retain the original Python feature builder, artifact fingerprint and model_info /
manifest checks; do not fabricate missing context, zero-fill missing weeks, train
again, or treat historical simulation as a current forecast.

### Proposed Live Data Source Provider (design only)

- Explicit Demo/Simulation/Live selection and as-of, with authenticated role/tenant
  scope and provenance. History namespace follows that explicit mode; Supabase as
  a transport does not imply the dataset is Live.
- Reuse the existing client and Phase 1.5 repository after schema verification.
  Distinguish auth_required, permission_denied, schema_error, invalid_data, stale,
  loading, ready and network failure states. Never catch an error and substitute
  fixtures; Demo requires an explicit user selection and visible label.
- Load bounded data via the authorized role, validate coverage/BOM/units and build
  a consistent run + snapshot identity. Cancel/ignore stale requests when source,
  tenant or as-of changes; never combine results from different scopes.
- Bulk history/feature building belongs in a trusted batch worker. Current Next.js
  `output: export` does not host a production inference API. No API/server code is
  created by this review.
- A future History implementation must use server-authenticated actors/timestamps,
  namespace-scoped unique keys and atomic idempotent audit transitions through the
  existing async repository port. No table or write is authorized/created here.

### Information to request from the project owner (no Secret Keys)

Ask for authorized Dashboard/schema viewing access or a schema-only export with
exact columns/types, PK/FK/unique constraints and indexes; the intended anon versus
authenticated SELECT grants/RLS and tenant/store scoping; the agreed Auth/test
account workflow; owner-side confirmation of the OpenAPI key restriction; and
dataset provenance, POS/PO lifecycle, pack units and known-on/archive mappings.
Request the existing V4 artifact metadata/fingerprint and Python runtime details.
Do not request service-role/secret keys, copy privileged keys into the frontend,
disable RLS or modify permissions as part of this task.
