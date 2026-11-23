# Phase 5A — bounded Supabase read access and schema gates

## Current result

Branch: `feature/atimet-forecast-v4-integration`.
Starting HEAD: `bcff3627f16b7be09f28f4fab67604a7829c9f1b`.
Supabase SDK installed and locked: 2.119.2. The existing
`src/lib/supabase.ts#getSupabaseClient` is reused; no second SDK client or new
dependency was introduced. Configuration matches `hgzmglxmismrwvolvrpk`, with a
publishable key present. No key/token values were logged or files edited.

Actual checks on 2026-11-23 used the existing SDK client without an authenticated
session. A wildcard discovery read and a later explicit-column diagnostic each
requested **at most one row per table**. Every response was HTTP 200 with zero
visible rows. Consequently, the request to inspect at least one row could not be
fulfilled under the current visible-data context. This does not establish that
the physical tables are empty or that RLS is definitely the cause.

| Table | Access result | Visible rows / count | Known-column select |
| --- | --- | --- | --- |
| Menu | empty_dataset | 0 / 0 | accepted |
| BOM | empty_dataset | 0 / 0 | accepted |
| POS | empty_dataset | 0 / 0 | accepted |
| SKU | empty_dataset | 0 / 0 | accepted |
| SKU_Master | empty_dataset | 0 / 0 | accepted |
| Promotion | empty_dataset | 0 / 0 | exact mapping unknown; wildcard diagnostic only |
| Festival_Calendar | empty_dataset | 0 / 0 | exact mapping unknown; wildcard diagnostic only |
| Purchase_Orders | empty_dataset | 0 / 0 | accepted |

The safe machine-readable report is generated in
`frontend/node_modules/.cache/supabase-live-read-phase5a/read-access-report.json`.
It contains statuses, selected column names and schema shapes only, not raw
records, customer information, keys or tokens. Observed JavaScript types, when a
sample exists in a future run, must not be mistaken for PostgreSQL column types.

## Permissions / schema constraints

Bounded requests for public-table constraint metadata through
`information_schema.table_constraints` and policy metadata through
`pg_catalog.pg_policies` both returned **406 / PGRST106** with this Data API role.
These schemas were not available through the current API configuration. No
attempt was made to expose them, change grants/RLS, create a SQL RPC or switch to
a privileged key. PK, FK, unique constraints and policy definitions remain
unverified for all eight tables.

No auth session was present in this Node diagnostic. Login remains the existing
demo navigation flow; no credentials, login UI or Browser session were inspected
or modified. HTTP 200 and zero visible count may reflect RLS filtering, tenant
scope, or physically empty data. Ask the owner to establish which applies.

## Mapping/data findings and unresolved checks

Accepted explicit selects confirm these names can be used in the current query
context, not their SQL types, values, relationship validity or production fitness:

- Menu: `SKU_ID`, `SKU_Name`.
- BOM: `Menu_SKU_ID`, `Ingredient_SKU_ID`, `Quantity`, `UOM`, `Unit_Cost ($)`,
  `Extended_Cost ($)`.
- POS: `Order_DateTime`, `Menu_SKU_ID`, `Quantity`, `Promotion_ID`.
- SKU: `Date`, `SKU_ID`, `Closing_Stock`, `Base_Unit`.
- SKU_Master: `SKU_ID`, `SKU_Name`, `Base_Unit`, `Lead_Time_Days`,
  `Safety_Days_Assumed`, `Min_Order_Purchase_Units`.
- Purchase_Orders: `Batch_ID`, `SKU_ID`, `Order_Date`, `Receipt_Date`, `Qty_Base`,
  `Status`.

Still pending because no rows were visible:

1. Completed/cancelled/refunded POS semantics, line-level identity and net quantity.
2. Purchase/base-unit conversion, actual unit strings and pack sizes.
3. Menu → BOM → ingredient references and recipe completeness.
4. SKU exact as-of snapshot grain, duplicate SKU/day versus separate lots and
   freshness. No Closing_Stock cross-day/batch SUM is inferred.
5. PO status lifecycle, partial receipts, remaining/pending base quantity and
   scheduled versus actual receipt dates. Pending PO remains unknown.
6. Promotion/Festival actual field names, ranges, known-on metadata and item/archive
   links. Future events need evidence that they were known by as-of.
7. Which source data is Demo/Simulation/Live; a future-dated dataset must not be
   relabeled Live just because it is hosted in Supabase.

## Implementation

New files:

- `supabaseLiveAccess.ts`: safe bounded diagnostics; distinct connection_error,
  authentication_required, permission_denied, empty_dataset, schema_mismatch and
  success outcomes. Does not return raw sample values in reports.
- `supabaseSchemaValidation.ts`: authoritative PK/unique constraint evidence gate
  and sample duplicate/null-key falsification checks. A successful sample never
  proves global uniqueness. No production key is invented.
- `forecastDataSourceProvider.ts`: explicit demo/simulation/live orchestration
  using the existing V4 Demo fixture, Phase 1.5 repository/adapters and preparation
  pipeline. It is not imported by Forecast, Messenger or routes.
- `supabaseLiveAccess.test.ts`: mock/unit tests, no database side effects.
- `scripts/check-phase5a.cjs`: offline test runner.
- `scripts/check-supabase-live-read.cjs`: explicit opt-in read-only network audit.
- This document.

Modified: `supabaseForecastRepository.ts` only adds optional HTTP status/error-code
metadata to existing read errors, allowing the Provider to retain the distinction
between authentication, permissions and schema/network failures. Query behavior
and existing callers remain compatible.

## Provider usage / fail-closed behavior

```ts
const provider = createForecastDataSourceProvider();
const demo = await provider.load({ mode: "demo" }); // existing fixture; no network

// With no owner-confirmed classification/schema, this returns an explicit error,
// never a demo forecast pretending to be Live.
const live = await provider.load({
  mode: "live", asOfDate: "2026-11-22", today: "2026-11-23",
  historyStart: "2026-11-16",
});
```

To enable a real prepared-source read, the composition boundary must provide an
owner-confirmed datasetClassification, verified column/date-type manifest,
PK/unique-key evidence for each table, and audited POS completeness/net-sales
semantics. The evidence reference is a trusted integration input, not something
to accept blindly from arbitrary Browser JSON. Simulation additionally requires
a nonempty simulationId; Live rejects a simulation namespace. No dates/transport
names are used to infer the mode.

After a bounded Menu access probe, every paginated table must have a matching
authorized PK/unique constraint export reference, non-null key columns and fixed
ordering. The actual POS key is unknown. In particular,
`Order_DateTime + Menu_SKU_ID` and the tests' `mock_id` are not asserted as real
keys. Obtain actual line-level identity or a verified unique composite key first.

Reads reuse 500-row pages and a 10,000-row collection ceiling. The Provider only
accepts complete Monday–Sunday windows of at most 56 days. Larger workloads or
collection-limit failures explicitly require server batch processing. The existing
`streamSalesHistory` supports batches, but offset pagination is not a database
snapshot and cannot detect every same-count concurrent edit; use a stable export
or authorized read snapshot for reproducible jobs.

Mandatory empty inputs, missing/stale inventory, invalid numeric/unit mapping,
incomplete coverage and unknown POS semantics fail explicitly. Live future as-of
dates, future sales and future PO facts without verified known-on semantics do
not become ready data. Known future calendar plans remain subject to the existing
known-on filter. No catch handler substitutes fixtures. Errors use stable reason
codes and never expose raw SDK messages/secrets.

`ready` for a Supabase source means the existing preparation quality gates passed;
`inferenceReady` remains false. No predictions, production inference API, real
purchase orders or remote History writes are created here. Current Forecast and
Sophie AI remain on their existing Demo flow.

## Tests and commands

From frontend:

```text
node src/features/sophie-ai-experiment/scripts/check-phase5a.cjs
npm.cmd run typecheck -- --incremental false
```

Opt-in network diagnostic (reads only; never run as part of offline tests):

```text
node src/features/sophie-ai-experiment/scripts/check-supabase-live-read.cjs
```

Phase 5A: 11 tests passed. Regression checks: Phase 1 32, Phase 1.5 20, Phase 2 15,
Phase 3 10, Phase 4 14 — all passed. Total: 102 tests. Typecheck passed. No lint
script exists in package.json. Browser automation was not used; no new UI was
introduced, and existing History UI manual verification remains pending.

## Required owner confirmations before Phase 5B

- Confirm the expected Auth/anon role, tenant/store scope and approved read access;
  explain zero visible rows despite the previously reported populated dataset.
  Provide an authorized test-account workflow or schema/data review session, not
  secret/service-role keys or passwords in chat. Do not disable RLS.
- Provide a schema-only export or authorized metadata viewing access with exact
  columns/types, PK/FK/unique constraints, nullability and relevant indexes. Include
  a real POS unique key and the intended snapshot grain for SKU.
- Confirm Promotion/Festival known-on and item/archive mappings, POS cancellation/
  refund rules, unit/pack conversions and PO pending/receipt semantics.
- Confirm which dates/data are simulation and which are verified Live; audit future
  leakage and coverage before declaring source readiness.
- Supply existing Python V4 artifact identity/runtime/feature metadata and the six
  raw prediction-context tables. Keep the original feature builder and exact
  ordered feature list; do not invent missing context or train again.

No Stage/Commit/Push/Pull/Merge/Cherry-pick is performed by this phase. Login/Logo,
environment, credentials, database schema/RLS, models and routes are unchanged.
